/** Payments that customers dispute, what staff answer, and what a lost dispute takes back. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Deferred, Effect, Fiber, flow, Redacted, Ref, Schema, Stream, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { Answer, type DisputeSelection, type EvidenceKind, missingIn } from "#domain/Disputes";
import { type CustomerId, InvoiceId, TransactionId } from "#domain/Ids";
import { ContactPermission } from "#domain/Vocabulary";
import { catalogs } from "#localization/Catalogs";
import { disputeReason } from "#localization/Disputed";
import * as Accounts from "#server/Accounts";
import { asThemselves } from "#server/Actor";
import * as Attachments from "#server/Attachments";
import * as Billing from "#server/Billing";
import * as CorrectionPreviews from "#server/CorrectionPreviews";
import { Database } from "#server/database/Database";
import * as Disputes from "#server/Disputes";
import * as Exports from "#server/Exports";
import * as Failures from "#server/Failures";
import * as InvoiceList from "#server/InvoiceList";
import type { Event, Gateway } from "#server/modules/Gateway";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as OwnCredit from "#server/OwnCredit";
import * as OwnPayments from "#server/OwnPayments";
import * as Reports from "#server/Reports";
import * as Sessions from "#server/Sessions";
import * as Totals from "#server/Totals";
import * as Transactions from "#server/Transactions";

import { answerOf, upload } from "../support/desk.ts";
import * as World from "../support/world.ts";

/** What Stripe tells of $10 that were paid as `pi_1`. */
const payment = (payableId: InvoiceId) =>
  ({ _tag: "Paid", payableId, reference: "pi_1", amount: World.dollars(1000), fee: null, kept: null }) as const;

/** A customer whose order of a service for $10 was paid through Stripe as `pi_1`. */
const paid = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const { invoice } = yield* World.order(customerId, {
    products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))],
  });
  yield* World.tell(payment(invoice.id));
  yield* World.work;
  return { customerId, invoiceId: invoice.id };
});

const disputed = (changes: Partial<Extract<Event, { _tag: "Disputed" }>> = {}) =>
  ({
    _tag: "Disputed",
    payment: "pi_1",
    reference: "du_1",
    amount: World.dollars(1000),
    reason: "fraudulent",
    state: "answer",
    dueBy: DateTime.makeUnsafe("2025-01-22T12:00:00Z"),
    fee: null,
    takesBack: true,
    ...changes,
  }) as const;

const disputeOf = (customerId: CustomerId) =>
  Database.use(({ read }) => known(read.query.disputes.findFirst({ where: { customerId } })));

const longAgo = CalendarDate.make("2000-01-01");
const until = (day: string) => DateTime.makeUnsafe(`${day}T12:00:00Z`);

/** The disputes in the order of the list. */
const inTurn = Effect.map(inquiry(Disputes.list({})), ({ entries }) => Array.map(entries, Struct.get("reference")));

/** The disputes that are meant, the latest first. */
const sought = (selection: DisputeSelection) =>
  Effect.map(inquiry(Disputes.newest(selection, 10)), Array.map(Struct.get("reference")));

const invoiceState = (id: InvoiceId) =>
  Effect.map(World.invoiceNow(id), ({ paid: got, status }) => ({ paid: got, status }));

layer(World.layer, { buildPerTest: true })("Disputes", (test) => {
  test.effect("stand in the order in which staff have to answer, and those that are over at the end", () =>
    Effect.gen(function* () {
      const { invoiceId } = yield* paid;
      const part = { amount: World.dollars(100), takesBack: false };
      yield* World.tell(disputed({ ...part, reference: "over", state: "won", dueBy: null }));
      yield* World.tell(disputed({ ...part, reference: "waits", state: "waits", dueBy: until("2025-01-10") }));
      yield* World.tell(disputed({ ...part, reference: "later", dueBy: until("2025-02-20") }));
      yield* World.tell(disputed({ ...part, reference: "open", dueBy: null }));
      yield* World.tell(disputed({ ...part, reference: "soon", dueBy: until("2025-01-22") }));
      assert.deepStrictEqual(yield* inTurn, ["soon", "later", "open", "waits", "over"]);
      const { entries } = yield* inquiry(Disputes.list({ invoiceId, state: "won" }));
      const found = Array.map(entries, ({ invoices, reference }) => [
        reference,
        ...Array.map(invoices, Struct.get("number")),
      ]);
      assert.deepStrictEqual(found, [["over", "INV-1"]]);
      assert.deepStrictEqual(yield* inquiry(Disputes.counts({ invoiceId })), {
        all: 5,
        answer: 3,
        waits: 1,
        won: 1,
        lost: 0,
      });
      assert.deepStrictEqual(yield* sought({ search: "wait" }), ["waits"]);
      assert.lengthOf(yield* sought({ search: "inv-1" }), 5);
      assert.lengthOf(yield* sought({ search: "inv-1", cause: "duplicate" }), 0);
      assert.lengthOf(yield* sought({ from: longAgo }), 5);
      assert.lengthOf(yield* sought({ until: longAgo }), 0);
    }),
  );

  test.effect("are told of with the payment, its invoice, its order and its customer until they are over", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* paid;
      const { read } = yield* Database;
      const order = yield* known(read.query.orders.findFirst({ where: { customerId } }));
      /** What every place says of it that shows the payment. */
      const told = Effect.gen(function* () {
        const { payments } = yield* inquiry(Billing.staffView(invoiceId));
        const [seen] = payments;
        const listed = yield* inquiry(Transactions.list({ customerId }));
        const invoices = yield* inquiry(InvoiceList.list({ customerId }));
        return {
          invoice: seen?.dispute,
          payment: (yield* inquiry(Transactions.view(seen?.id ?? TransactionId.make(invoiceId)))).dispute,
          payments: listed.entries[0]?.dispute,
          order: (yield* inquiry(Orders.staffView(order.id))).payment?.dispute,
          customer: (yield* inquiry(ofAccount(customerId)(Accounts.staffView))).money?.disputes[0] ?? null,
          isListed: invoices.entries[0]?.isDisputed,
          counted: (yield* inquiry(Transactions.counts({ customerId }))).disputed,
        };
      });
      const nowhere = {
        invoice: null,
        payment: null,
        payments: null,
        order: null,
        customer: null,
        isListed: false,
        counted: 0,
      };
      assert.deepStrictEqual(yield* told, nowhere);

      yield* World.tell(disputed());
      const { dueBy, id } = yield* disputeOf(customerId);
      const open = { id, dueBy, state: "answer", amount: World.dollars(1000) } as const;
      assert.deepStrictEqual(yield* told, {
        invoice: open,
        payment: open,
        payments: open,
        order: open,
        customer: open,
        isListed: true,
        counted: 1,
      });

      yield* World.tell(disputed({ state: "won", dueBy: null }));
      assert.deepStrictEqual(yield* told, nowhere);
    }),
  );

  test.effect("are noted once and told to staff, and a lost one takes its payment back with the fee", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* paid;
      yield* World.tell(disputed());
      yield* World.tell(disputed({ state: "waits", dueBy: null, cause: "unauthorized" }));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("StaffDispute"), 1);
      const dispute = yield* disputeOf(customerId);
      World.isWith(dispute, { state: "waits", amount: 1000, strikeId: null });
      // Staff read the cause in their language, and the words of the provider only where it has none.
      assert.strictEqual(disputeReason(catalogs.de, dispute), "Zahlung nicht autorisiert");
      assert.strictEqual(disputeReason(catalogs.de, { ...dispute, cause: null }), "fraudulent");
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 1000, status: "paid" });

      const lost = disputed({ state: "lost", dueBy: null, fee: World.dollars(1500) });
      yield* World.tell(lost);
      yield* World.tell(lost);
      yield* World.work;
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 0, status: "unpaid" });
      const { strikeId } = yield* disputeOf(customerId);
      const strikes = yield* Database.use(({ read }) =>
        read.query.transactions.findMany({ where: { strikeOf: { isNotNull: true } } }),
      );
      assert.deepStrictEqual(
        Array.map(strikes, ({ amount, fee, id }) => ({ amount, fee, isOfDispute: id === strikeId })),
        [{ amount: -1000, fee: 1500, isOfDispute: true }],
      );
    }),
  );

  test.effect("leave the payment to staff if more is lost than is left, or the provider pays back by a refund", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* paid;
      yield* World.tell({ _tag: "Refunded", payment: "pi_1", reference: "re_1", amount: World.dollars(300) });
      const before = yield* invoiceState(invoiceId);
      yield* World.tell(disputed({ state: "lost" }));
      yield* World.tell(disputed({ reference: "du_2", state: "lost", amount: World.dollars(100), takesBack: false }));
      assert.deepStrictEqual(yield* invoiceState(invoiceId), before);
      const all = yield* Database.use(({ read }) => read.query.disputes.findMany({ where: { customerId } }));
      assert.deepStrictEqual(
        Array.map(all, ({ state, strikeId }) => ({ state, strikeId })),
        [
          { state: "lost", strikeId: null },
          { state: "lost", strikeId: null },
        ],
      );
      World.isWith(yield* inquiry(Disputes.view((yield* disputeOf(customerId)).id)), { outcome: "left" });
    }),
  );

  test.effect("about parts of a payment take back just that, each by itself, and bring it back when they are won", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* paid;
      const { read } = yield* Database;
      const nextDue = Effect.map(known(read.query.services.findFirst()), (service) => service.nextDue);
      const paidUntil = yield* nextDue;
      const one = disputed({ state: "lost", amount: World.dollars(400), fee: World.dollars(150) });
      const two = disputed({ reference: "du_2", state: "lost", amount: World.dollars(250) });
      const outcomes = Effect.gen(function* () {
        const all = yield* read.query.disputes.findMany({ where: { customerId }, orderBy: { id: "asc" } });
        return yield* Effect.forEach(all, ({ id }) => Effect.map(inquiry(Disputes.view(id)), Struct.get("outcome")));
      });
      const sums = Effect.gen(function* () {
        const [all] = yield* inquiry(Transactions.sums({ customerId }));
        const { money } = yield* inquiry(ofAccount(customerId)(Totals.ofCustomer));
        const amounts: ReadonlyArray<number | undefined> = [
          all?.received.amount,
          all?.paidOut.amount,
          money?.received.amount,
          money?.refunded.amount,
        ];
        return amounts;
      });

      yield* World.tell(one);
      yield* World.tell(one);
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 600, status: "unpaid" });
      assert.notStrictEqual(yield* nextDue, paidUntil);
      assert.deepStrictEqual(yield* outcomes, ["takenBack"]);
      assert.deepStrictEqual(yield* sums, [600, 0, 600, 0]);
      const { payments } = yield* inquiry(Billing.staffView(invoiceId));
      assert.deepStrictEqual(
        Array.map(payments, ({ amount, isStruck, kind, refundable }) => [kind, amount, isStruck, refundable]),
        [
          ["payment", 1000, false, 600],
          ["strike", -400, false, 0],
        ],
      );

      const entry = yield* known(
        read.query.transactions.findFirst({ where: { customerId, strikeOf: { isNull: true } } }),
      );
      const session = World.contactOf(customerId, ContactPermission.literals);
      const own = yield* inquiry(ofAccount(customerId)(OwnPayments.view(session, entry.id)));
      assert.deepStrictEqual(
        Array.map(own.related, ({ amount, kind }) => [kind, amount]),
        [["strike", -400]],
      );
      // Nobody has paid anything back, so staff do not read that either.
      const { refunded, struck } = yield* inquiry(Transactions.view(entry.id));
      assert.deepStrictEqual([refunded.amount, struck.amount], [0, 400]);
      // It is one payment still, of which less came in.
      const span = { from: longAgo, until: CalendarDate.make("2025-12-31") };
      const { rows } = yield* inquiry(Reports.view("gateways", span));
      assert.deepStrictEqual(Array.map(rows, flow(Array.take(4), Array.drop(2))), [
        [
          { _tag: "Count", value: 1 },
          { _tag: "Money", value: World.dollars(600) },
        ],
      ]);

      yield* World.tell(two);
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 350, status: "unpaid" });
      yield* World.tell({ ...one, state: "won" });
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 750, status: "unpaid" });
      assert.deepStrictEqual(yield* outcomes, ["won", "takenBack"]);

      // No more goes back than is left, and nothing of the payment is once that is struck as well.
      const view = yield* inquiry(Transactions.view(entry.id));
      World.isWith(view, { isStruck: false, refunded: World.dollars(0), struck: World.dollars(250) });
      assert.deepStrictEqual(
        Array.map(view.related, ({ amount, kind }) => [kind, amount]),
        [
          ["strike", -400],
          ["strike", -250],
          ["restore", 400],
        ],
      );
      yield* World.tell(disputed({ reference: "du_3", state: "lost", amount: World.dollars(751) }));
      assert.deepStrictEqual(yield* outcomes, ["won", "takenBack", "left"]);
      yield* World.tell(disputed({ reference: "du_4", state: "lost", amount: World.dollars(750) }));
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 0, status: "unpaid" });
      World.isWith(yield* inquiry(Transactions.view(entry.id)), { isStruck: true });
      yield* World.tell({ ...two, state: "won" });
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 250, status: "unpaid" });
      assert.deepStrictEqual(yield* sums, [250, 0, 250, 0]);
    }),
  );

  test.effect("tell staff once how they ended, and what that means for the payment", () =>
    Effect.gen(function* () {
      const { mails } = yield* World.Outside;
      const { customerId, invoiceId } = yield* paid;
      const told = Effect.gen(function* () {
        yield* World.work;
        const all = yield* Ref.getAndSet(mails, []);
        return Array.flatMap(all, (mail) =>
          mail._tag === "StaffDispute" ? ["open"] : mail._tag === "StaffDisputeDecided" ? [mail.outcome] : [],
        );
      });
      yield* Ref.set(mails, []);
      yield* World.tell(disputed());
      assert.deepStrictEqual(yield* told, ["open"]);
      yield* World.tell(disputed({ state: "lost" }), disputed({ state: "lost" }));
      assert.deepStrictEqual(yield* told, ["takenBack"]);
      yield* World.tell(disputed({ state: "won" }));
      assert.deepStrictEqual(yield* told, ["won"]);

      // One that is lost at once cannot be answered, so nobody is asked to.
      yield* World.tell(disputed({ reference: "du_2", state: "lost", amount: World.dollars(1400) }));
      assert.deepStrictEqual(yield* told, ["left"]);
      yield* World.tell(disputed({ reference: "du_3", state: "lost", takesBack: false }));
      yield* World.tell({ _tag: "Refunded", payment: "pi_1", reference: "re_1", amount: World.dollars(1000) });
      assert.deepStrictEqual(yield* told, ["refunded"]);
      World.isWith(yield* World.invoiceNow(invoiceId), { status: "refunded" });
      const all = yield* Database.use(({ read }) =>
        read.query.disputes.findMany({ where: { customerId }, orderBy: { id: "asc" } }),
      );
      const views = yield* Effect.forEach(all, ({ id }) => inquiry(Disputes.view(id)));
      assert.deepStrictEqual(Array.map(views, Struct.get("outcome")), ["won", "refunded", "refunded"]);
    }),
  );

  test.effect("that are won after they were lost bring the payment back, and what it paid for", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* paid;
      const { read } = yield* Database;
      const nextDue = Effect.map(known(read.query.services.findFirst()), (service) => service.nextDue);
      const viewNow = Effect.flatMap(disputeOf(customerId), ({ id }) => inquiry(Disputes.view(id)));
      const counted = Effect.gen(function* () {
        const [sums] = yield* inquiry(Transactions.sums({ customerId }));
        const { money } = yield* inquiry(ofAccount(customerId)(Totals.ofCustomer));
        const amounts: ReadonlyArray<number | undefined> = [
          sums?.received.amount,
          sums?.paidOut.amount,
          money?.received.amount,
          money?.fees.amount,
        ];
        return amounts;
      });
      const lost = disputed({ state: "lost", dueBy: null, fee: World.dollars(150) });
      const won = disputed({ state: "won", dueBy: null });

      yield* World.setDay("2025-01-20");
      yield* World.tell(lost);
      World.isWith(yield* viewNow, { outcome: "takenBack" });
      assert.strictEqual(yield* nextDue, "2025-01-15");
      assert.deepStrictEqual(yield* counted, [0, 0, 0, 150]);

      // Whoever tells of the payment once more does not say that it is back.
      yield* World.setDay("2025-01-21");
      yield* World.tell(payment(invoiceId), lost);
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 0, status: "unpaid" });

      yield* World.tell(payment(invoiceId), won);
      yield* World.tell(won);
      World.isWith(yield* viewNow, { outcome: "won", state: "won" });
      World.isWith(yield* World.invoiceNow(invoiceId), { paid: 1000, status: "paid", paidOn: "2025-01-21" });
      assert.strictEqual(yield* nextDue, "2025-02-15");
      assert.deepStrictEqual(yield* counted, [1000, 0, 1000, 150]);
      const { payments } = yield* inquiry(Billing.staffView(invoiceId));
      assert.deepStrictEqual(
        Array.map(payments, ({ amount, isStruck, kind, refundable }) => [kind, amount, isStruck, refundable]),
        [
          ["payment", 1000, false, 1000],
          ["strike", -1000, true, 0],
          ["restore", 1000, false, 0],
        ],
      );

      // The payment is as it was: it can go back at the provider, or be lost once more.
      yield* World.tell(lost);
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 0, status: "unpaid" });
      yield* World.tell(won);
      yield* World.tell({ _tag: "Refunded", payment: "pi_1", reference: "re_1", amount: World.dollars(1000) });
      World.isWith(yield* World.invoiceNow(invoiceId), { status: "refunded", paid: 0 });
      assert.deepStrictEqual(yield* counted, [1000, 1000, 1000, 300]);
    }),
  );

  test.effect("that are won too late to pay the invoice give the money as credit", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* paid;
      yield* World.tell(disputed({ state: "lost", fee: World.dollars(150) }));
      yield* World.pay({ id: invoiceId, customerId }, "transfer");
      yield* World.tell(disputed({ state: "won" }));
      World.isWith(yield* World.invoiceNow(invoiceId), { status: "paid" });
      assert.strictEqual(yield* World.creditOf(customerId), 1000);
      const { movements } = yield* inquiry(Disputes.view((yield* disputeOf(customerId)).id));
      assert.deepStrictEqual(
        Array.map(movements, ({ amount, fee, invoices, kind }) =>
          Array.join([kind, `${amount}`, `${fee}`, ...Array.map(invoices, ({ number }) => `${number}`)], " "),
        ),
        ["payment 1000 0 INV-1", "strike -1000 150 INV-1", "payment 1000 0 INV-1", "restore 1000 0 INV-1"],
      );
    }),
  );

  test.effect("are noted once and end the same, whoever tells of them at the same time", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* paid;
      const lost = disputed({ state: "lost" });
      const won = disputed({ state: "won" });
      yield* World.tell(lost);
      yield* Effect.all(
        Array.map([won, won, won], (event) => World.tell(event)),
        { concurrency: "unbounded" },
      );
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 1000, status: "paid" });
      yield* Effect.all(
        Array.map([lost, won, lost, won, lost], (event) => World.tell(event)),
        { concurrency: "unbounded" },
      );
      const { state } = yield* disputeOf(customerId);
      assert.deepStrictEqual(
        yield* invoiceState(invoiceId),
        state === "won" ? { paid: 1000, status: "paid" } : { paid: 0, status: "unpaid" },
      );
      assert.strictEqual(yield* World.creditOf(customerId), 0);
    }),
  );

  test.effect("leave the payment to staff if it became credit that is spent", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      yield* World.tell(
        payment(yield* World.onAccount(customerId, OwnCredit.buy({ amount: Amount.Positive.make(1000) }))),
      );
      const plan = yield* World.addProduct({ prices: { monthly: 700 } });
      const { invoice } = yield* World.order(customerId, { products: [World.cartProduct(plan)] });
      yield* World.tell(disputed({ state: "lost" }));
      yield* World.tell(disputed({ state: "lost" }));
      const { id, state } = yield* disputeOf(customerId);
      assert.strictEqual(state, "lost");
      World.isWith(yield* inquiry(Disputes.view(id)), { outcome: "left" });
      assert.strictEqual(yield* World.creditOf(customerId), 300);
      assert.deepStrictEqual(yield* invoiceState(invoice.id), { paid: 0, status: "paid" });
    }),
  );

  test.effect("of payments that the books do not have are told to staff, unless nothing was ever there to lose", () =>
    Effect.gen(function* () {
      yield* paid;
      const waiting = Effect.map(World.failures, Array.map(Struct.get("subject")));
      // A bank debit that failed before it arrived was never booked.
      yield* World.tell(disputed({ payment: "pi_2", reference: "du_2", state: "lost" }));
      assert.deepStrictEqual(yield* waiting, []);

      yield* World.tell(disputed({ payment: "pi_3", reference: "du_3" }));
      yield* World.tell(disputed({ payment: "pi_3", reference: "du_3" }));
      assert.deepStrictEqual(yield* waiting, ["Stripe du_3"]);

      // The payment has arrived and is not booked yet, so the books have to learn that it is gone again.
      const unknown = InvoiceId.make("01948a3e-0000-7000-8000-000000000000");
      yield* World.tell({ ...payment(unknown), reference: "pi_4" });
      yield* World.tell(disputed({ payment: "pi_4", reference: "du_4", state: "lost" }));
      assert.deepStrictEqual(yield* waiting, ["Stripe du_3", "Stripe pi_4", "Stripe du_4"]);
      assert.lengthOf(yield* Database.use(({ read }) => read.query.disputes.findMany()), 0);
    }),
  );

  test.effect("stand as the provider told last, whenever that is noted", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const { invoice } = yield* World.order(customerId, {
        products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))],
      });
      yield* World.tell(disputed());
      yield* World.setDay("2025-01-16");
      yield* World.tell(payment(invoice.id), disputed({ state: "lost" }));
      assert.lengthOf(yield* World.failures, 1);
      yield* operation(Failures.retryAll({}));
      yield* World.work;
      assert.lengthOf(yield* World.failures, 0);
      World.isWith(yield* disputeOf(customerId), { state: "lost" });
      assert.deepStrictEqual(yield* invoiceState(invoice.id), { paid: 0, status: "unpaid" });
    }),
  );

  test.effect("are answered with a draft from the account, and only until the evidence is sent", () =>
    Effect.gen(function* () {
      const { calls } = yield* World.Outside;
      const { customerId } = yield* paid;
      const owner = yield* World.ownerOf(customerId);
      yield* operation(Sessions.begin(owner, ["password"])).pipe(asThemselves(owner, "203.0.113.9"));
      yield* World.tell(disputed());
      const { id } = yield* disputeOf(customerId);
      const { evidence: draft, isAnsweredHere, isDraft, link } = yield* inquiry(Disputes.view(id));
      // What the records do not have is missing, and nothing goes to the bank without it.
      assert.isTrue(isDraft);
      assert.deepStrictEqual(missingIn(draft), ["cancellationPolicyDisclosure", "refundPolicyDisclosure"]);
      const rules = { cancellationPolicyDisclosure: "At any time", refundPolicyDisclosure: "Within 14 days" };
      const evidence = { ...draft, ...rules, uncategorizedText: "They wrote on 12 January" };
      const isAnswer = Schema.is(Answer);
      assert.isTrue(isAnswer({ evidence: draft, submit: false }));
      assert.isFalse(isAnswer({ evidence: { ...evidence, refundPolicyDisclosure: " " }, submit: true }));
      assert.isTrue(isAnswer({ evidence, submit: true }));
      assert.strictEqual(evidence.serviceDate, "15 Jan 2025");
      assert.match(evidence.accessActivityLog, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z, 203\.0\.113\.9, .+\n$/);
      assert.isTrue(isAnsweredHere);
      assert.strictEqual(link, "https://pay.example/disputes");
      assert.strictEqual(evidence.customerName, "Ada Lovelace");
      assert.match(evidence.customerEmailAddress, /^customer\d+@example\.com$/);
      assert.notStrictEqual(evidence.productDescription, "");

      yield* Disputes.answer(id, { ...evidence, serviceDate: "January 2025" }, false);
      yield* Disputes.answer(id, evidence, true);
      const refusal = yield* Effect.flip(Disputes.answer(id, evidence, true));
      assert.deepInclude(refusal, { _tag: "Refused", rule: "dispute_not_answerable" });
      assert.deepStrictEqual(Array.filter(yield* Ref.get(calls), String.startsWith("answer")), [
        `answer du_1: ${evidence.productDescription}`,
        `answer du_1 for good: ${evidence.productDescription}`,
      ]);
      World.isWith(yield* disputeOf(customerId), { evidence });
      assert.isNotNull((yield* disputeOf(customerId)).submittedAt);

      // The rules are the same for whoever disputes next, and nothing else is taken over.
      const { id: other } = yield* World.addCustomer();
      const buying = OwnCredit.buy({ amount: Amount.Positive.make(1000) });
      yield* World.tell({ ...payment(yield* World.onAccount(other, buying)), reference: "pi_2" });
      yield* World.tell(disputed({ payment: "pi_2", reference: "du_2" }));
      const next = yield* inquiry(Disputes.view((yield* disputeOf(other)).id));
      assert.isTrue(next.isDraft);
      World.isWith(next.evidence, { ...rules, uncategorizedText: "" });
    }),
  );

  test.effect("take a file for each thing that it shows, which go to the bank once and with the evidence", () =>
    Effect.gen(function* () {
      const { customerId } = yield* paid;
      yield* World.tell(disputed());
      const { id } = yield* disputeOf(customerId);
      const { evidence } = yield* inquiry(Disputes.view(id));
      const keep = (kind: EvidenceKind, ...uploads: ReadonlyArray<Attachments.Upload>) =>
        Attachments.withFiles(
          uploads,
          (files) => operation(Disputes.keepFile(id, kind, files)),
          "accounts",
          "downloads",
        );
      assert.strictEqual(yield* answerOf(keep("receipt", upload("bill.pdf"))), "dispute_not_answerable");
      const sent = yield* Ref.make<ReadonlyArray<ReadonlyArray<unknown>>>([]);
      const answer: Gateway["answer"] = (_reference, _evidence, _submit, files) =>
        Ref.update(
          sent,
          Array.append(Array.map(files, ({ content, kind, name }) => [kind, name, new TextDecoder().decode(content)])),
        ).pipe(Effect.as([disputed({ state: "waits", dueBy: null })]));
      const takes = { evidenceFiles: { types: [".pdf"], megabytes: 1 }, answer };
      yield* Effect.gen(function* () {
        yield* keep("receipt", upload("bill.pdf", "a bill"));
        yield* keep("receipt", upload("invoice.pdf", "an invoice"));
        yield* keep("other", upload("chat.pdf", "a talk"));
        assert.strictEqual(yield* answerOf(keep("service", upload("log.csv"))), "attachment_refused");
        assert.strictEqual(yield* answerOf(keep("service")), "file_missing");
        // What the provider takes, it takes for all of them together.
        const half = String.repeat(600_000)("x");
        yield* keep("contract", upload("contract.pdf", half));
        assert.strictEqual(yield* answerOf(keep("service", upload("log.pdf", half))), "attachment_refused");
        yield* operation(Disputes.removeFile(id, "contract"));
        assert.strictEqual(yield* answerOf(operation(Disputes.removeFile(id, "contract"))), "NotFound");
        World.isWith(yield* inquiry(Disputes.view(id)), {
          accepts: { types: [".pdf"], megabytes: 1, most: 1 },
          files: [
            { kind: "receipt", name: "invoice.pdf", size: 10 },
            { kind: "other", name: "chat.pdf", size: 6 },
          ],
        });
        // A draft leaves them here, as the provider takes each of them only once.
        yield* Disputes.answer(id, evidence, false);
        assert.deepStrictEqual(yield* Ref.get(sent), [[]]);
        yield* World.tell(disputed());
        yield* Disputes.answer(id, evidence, true);
        assert.deepStrictEqual(yield* Ref.get(sent), [
          [],
          [
            ["receipt", "invoice.pdf", "an invoice"],
            ["other", "chat.pdf", "a talk"],
          ],
        ]);
        const { content } = yield* inquiry(Disputes.file(id, "receipt"));
        assert.strictEqual(yield* Stream.mkString(Stream.decodeText(content)), "an invoice");
        assert.strictEqual(yield* answerOf(keep("receipt", upload("bill.pdf"))), "NotFound");
        assert.strictEqual(yield* answerOf(operation(Disputes.removeFile(id, "receipt"))), "NotFound");
      }).pipe(World.stripeWith(takes));
    }),
  );

  test.effect("say what it brings with it to give one up, without doing it", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* paid;
      const fee = World.dollars(1500);
      yield* World.tell(disputed({ fee }));
      const { id } = yield* disputeOf(customerId);
      World.isWith(yield* inquiry(Disputes.view(id)), { fee: World.dollars(1500) });
      const foreseen = yield* CorrectionPreviews.ofAcceptance(id);
      assert.deepStrictEqual(Array.map(foreseen, Struct.get("_tag")), ["Owed", "Suspension"]);
      World.isWith(foreseen[0], { of: World.dollars(1000) });
      World.isWith(yield* disputeOf(customerId), { state: "answer" });
      assert.deepStrictEqual(yield* invoiceState(invoiceId), { paid: 1000, status: "paid" });
      // The bank lets the payment stay, so nothing leaves the books.
      yield* World.tell(disputed({ fee, takesBack: false }));
      assert.deepStrictEqual(yield* CorrectionPreviews.ofAcceptance(id), []);
      yield* World.tell(disputed({ state: "lost", dueBy: null, fee }));
      assert.strictEqual(yield* answerOf(CorrectionPreviews.ofAcceptance(id)), "dispute_not_answerable");
    }),
  );

  test.effect("that match go into a file", () =>
    Effect.gen(function* () {
      yield* paid;
      yield* World.tell(disputed({ cause: "duplicate", reason: "duplicate", fee: World.dollars(1500) }));
      yield* World.tell(
        disputed({ reference: "du_2", amount: World.dollars(100), takesBack: false, state: "won", dueBy: null }),
      );
      const linesOf = Effect.fnUntraced(function* (selection: DisputeSelection) {
        const { content } = yield* inquiry(Exports.ofDisputes(selection, { language: "en", timeZone: null }));
        return Array.dropRight(String.split(yield* Stream.mkString(Stream.decodeText(content)), "\r\n"), 1);
      });
      const [names, first] = yield* linesOf({ state: "answer" });
      assert.strictEqual(
        names,
        "Reference,Customer,Email,Invoice,Payment method,Dispute reason,Reason as reported,Status,Opened on,Respond by,Evidence sent on,Currency,Amount,Fee",
      );
      assert.strictEqual(
        String.replace(/,customer\d+@example\.com,(.*needed),\d{4}-\d\d-\d\d,/, ",$1,")(first ?? ""),
        "du_1,Ada Lovelace,INV-1,Stripe,Charged twice,duplicate,Response needed,2025-01-22,,USD,10.00,15.00",
      );
      assert.lengthOf(yield* linesOf({}), 3);
    }),
  );

  test.effect("are given up at the provider", () =>
    Effect.gen(function* () {
      const { calls } = yield* World.Outside;
      const { customerId } = yield* paid;
      yield* World.tell(disputed());
      const { id } = yield* disputeOf(customerId);
      yield* Disputes.accept(id);
      assert.include(yield* Ref.get(calls), "accept du_1");
    }),
  );

  test.effect("are acted on by one of the staff at a time, which the log of modules has", () =>
    Effect.gen(function* () {
      const { customerId } = yield* paid;
      yield* World.tell(disputed());
      const { id } = yield* disputeOf(customerId);
      const { evidence } = yield* inquiry(Disputes.view(id));
      const [isAsked, isAnswered] = yield* Effect.all([Deferred.make<void>(), Deferred.make<void>()]);
      const accept = () =>
        Deferred.succeed(isAsked, undefined).pipe(
          Effect.andThen(Deferred.await(isAnswered)),
          Effect.as([disputed({ state: "lost" })]),
        );
      yield* Effect.gen(function* () {
        const first = yield* Effect.forkChild(Disputes.accept(id));
        yield* Deferred.await(isAsked);
        assert.strictEqual(yield* answerOf(Disputes.answer(id, evidence, true)), "action_in_progress");
        assert.strictEqual(yield* answerOf(Disputes.accept(id)), "action_in_progress");
        yield* Deferred.succeed(isAnswered, undefined);
        yield* Fiber.join(first);
        assert.strictEqual(yield* answerOf(Disputes.accept(id)), "dispute_not_answerable");
      }).pipe(World.stripeWith({ accept }));
      World.isWith(yield* disputeOf(customerId), { state: "lost" });
      const logged = yield* Database.use(({ read }) =>
        read.query.moduleLogs.findMany({
          where: { module: "stripe", action: { ne: "notification" } },
          columns: { action: true, request: true, customerId: true, failed: true },
        }),
      );
      assert.deepStrictEqual(logged, [{ action: "accept dispute", request: "du_1", customerId, failed: false }]);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("Kept bank accounts", (test) => {
  test.effect("are forgotten when the provider can charge them no more", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const token = Redacted.make("cus_1|pm_1");
      yield* World.tell({ _tag: "Kept", customerId: id, kept: { token, label: "IBAN •••• 3000", expires: null } });
      yield* World.tell({ _tag: "Lapsed", token });
      const left = yield* Database.use(({ read }) => read.query.payMethods.findMany({ where: { customerId: id } }));
      assert.lengthOf(left, 0);
    }),
  );
});
