import { assert, layer } from "@effect/vitest";
import { Array, Effect, Ref, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, InvoiceId, JointPaymentId } from "#domain/Ids";
import { keyOf } from "#domain/Purchases";
import { Email } from "#domain/Text";
import type { AccountMailKind, ContactPermission } from "#domain/Vocabulary";
import { computer } from "#plugin/Testing";
import { Actor } from "#server/Actor";
import * as Billing from "#server/Billing";
import { Writer } from "#server/database/Database";
import { mailTemplates } from "#server/database/schema/index";
import * as Invoices from "#server/Invoices";
import * as Ledger from "#server/Ledger";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as OwnInvoices from "#server/OwnInvoices";
import * as Payables from "#server/Payables";
import * as PaymentLinks from "#server/PaymentLinks";
import * as Payments from "#server/Payments";
import * as Transactions from "#server/Transactions";

import { addContact, addMember, answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

const invoiceFor = (customerId: CustomerId, amount: number, due = World.begin) =>
  Effect.map(
    World.onAccount(
      customerId,
      Invoices.raise({
        lines: [
          { kind: "manual", description: "Work", amount: Amount.Amount.make(amount), taxable: false, taxClassId: null },
        ],
        due,
      }),
    ),
    Struct.get("id"),
  );

const gather = (customerId: CustomerId, invoices: ReadonlyArray<InvoiceId>) =>
  World.onAccount(customerId, Payables.gatherOwn({ invoices }));

const viewOf = (customerId: CustomerId, id: JointPaymentId) =>
  inquiry(ofAccount(customerId)(OwnInvoices.jointView(id)));

/** A customer with three unpaid invoices, and what is to be paid for all of them. */
const joint = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const ids = yield* Effect.forEach([1000, 2000, 3000], (amount) => invoiceFor(customerId, amount));
  return { customerId, ids, id: yield* gather(customerId, ids) };
});

const statuses = Effect.forEach((id: InvoiceId) => Effect.map(World.invoiceNow(id), Struct.get("status")));

const paid = (payableId: JointPaymentId, amount: number, reference = "payment-1") =>
  ({ _tag: "Paid", payableId, reference, amount: World.dollars(amount), fee: World.dollars(90), kept: null }) as const;

layer(World.layer, { buildPerTest: true })("Several invoices", (test) => {
  test.effect("are paid at once, each with its part, and stay as they are", () =>
    Effect.gen(function* () {
      const { calls } = yield* World.Outside;
      const { customerId, id, ids } = yield* joint;
      const before = yield* viewOf(customerId, id);
      World.isWith(before, { balance: World.dollars(6000) });
      assert.strictEqual(before.shares?.subtotal, 6000);
      assert.deepStrictEqual(before.ways?.gateways[0]?.gateway, "stripe");
      yield* Payments.checkout({ customerId, id }, "stripe", computer);
      assert.include(yield* Ref.get(calls), "checkout INV-1, INV-2, INV-3");

      yield* World.tell(paid(id, 6000), paid(id, 6000));
      assert.deepStrictEqual(yield* statuses(ids), ["paid", "paid", "paid"]);
      assert.strictEqual(yield* World.creditOf(customerId), 0);
      World.isWith(yield* viewOf(customerId, id), { balance: World.dollars(0), ways: null });
      const { entries } = yield* inquiry(Transactions.list({ customerId }));
      assert.lengthOf(entries, 1);
      World.isWith(entries[0], { amount: World.dollars(6000), fee: World.dollars(90) });
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("InvoicePaid"), 3);
    }),
  );

  test.effect("ask only for what is still unpaid, and what comes too much becomes credit", () =>
    Effect.gen(function* () {
      const { customerId, id, ids } = yield* joint;
      const [one, two, three] = ids;
      assert(one !== undefined && two !== undefined && three !== undefined);
      yield* World.pay(yield* World.invoiceNow(two), "payment-0");
      World.isWith(yield* viewOf(customerId, id), { balance: World.dollars(4000) });
      // The customer has begun to pay before that.
      yield* World.tell(paid(id, 6000));
      assert.deepStrictEqual(yield* statuses(ids), ["paid", "paid", "paid"]);
      assert.strictEqual(yield* World.creditOf(customerId), 2000);
      assert.strictEqual(
        yield* answerOf(Payments.checkout({ customerId, id }, "stripe", computer)),
        "invoice_not_unpaid",
      );
    }),
  );

  test.effect("have no net amount and no taxes of their own once a part of one is paid", () =>
    Effect.gen(function* () {
      const { customerId, id, ids } = yield* joint;
      const [one] = ids;
      assert(one !== undefined);
      yield* World.pay(yield* World.invoiceNow(one), "payment-0", 400);
      World.isWith(yield* viewOf(customerId, id), { balance: World.dollars(5600), shares: null });
    }),
  );

  test.effect("say what happens to that which they are for if nobody pays, and until when it is paid otherwise", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      yield* World.setRules({ terminateAfter: 12 });
      const { id: serviceId } = yield* World.running(
        customerId,
        yield* World.addProduct({ prices: { monthly: 1000 } }),
      );
      yield* World.liveThrough("2025-02-01");
      const [renewal] = yield* World.unpaid(customerId);
      assert(renewal !== undefined);
      const work = yield* invoiceFor(customerId, 2000);
      const id = yield* gather(customerId, [renewal.id, work]);
      const stakes = Effect.map(viewOf(customerId, id), (view) =>
        Array.map(view.stakes, ({ next, until, what }) => ({ about: keyOf(what), next, until })),
      );
      const until = CalendarDate.make("2025-03-15");
      const suspended = CalendarDate.make("2025-02-18");
      // Work by hand is for nothing that goes on.
      assert.deepStrictEqual(yield* stakes, [{ about: serviceId, next: { step: "suspension", on: suspended }, until }]);

      yield* World.liveThrough(suspended);
      assert.strictEqual((yield* World.serviceNow(serviceId)).status, "suspended");
      const deleted = CalendarDate.make("2025-02-27");
      assert.deepStrictEqual(yield* stakes, [{ about: serviceId, next: { step: "termination", on: deleted }, until }]);
      yield* World.pay(yield* World.invoiceNow(renewal.id), "payment-0");
      assert.deepStrictEqual(yield* stakes, []);
    }),
  );

  test.effect("name whoever gets the receipts by mail, and tell a member of others only if they may see them", () =>
    Effect.gen(function* () {
      const { customerId, id } = yield* joint;
      const books = yield* addContact(customerId, { email: Email.make("books@example.com"), copies: ["invoice"] });
      const receipt = Effect.map(viewOf(customerId, id), (view) => view.receipt);
      const owner = "customer0@example.com";
      assert.deepStrictEqual(yield* receipt, { to: [owner, books.email], others: 0 });

      const asMember = (permissions: ReadonlyArray<ContactPermission>, copies: ReadonlyArray<AccountMailKind>) =>
        Effect.gen(function* () {
          const email = Email.make(`${Array.join(permissions, "-")}@example.com`);
          const member = yield* addMember(customerId, { email, rights: World.rightsTo(...permissions), copies });
          const actor = { _tag: "User", id: member.userId, contactId: member.id, program: null, ip: "" } as const;
          return yield* Effect.provideService(receipt, Actor, actor);
        });
      assert.deepStrictEqual(yield* asMember(["billing"], []), { to: [], others: 2 });
      assert.deepStrictEqual(yield* asMember(["billing", "contacts"], ["invoice"]), {
        to: [owner, books.email, "billing-contacts@example.com"],
        others: 0,
      });

      yield* operation(
        Writer.use((writer) =>
          writer.insert(mailTemplates).values({ message: "InvoicePaid", disabled: true, drafts: {} }),
        ),
      );
      assert.deepStrictEqual(yield* receipt, { to: [], others: 0 });
    }),
  );

  test.effect("belong to one customer, and are unpaid", () =>
    Effect.gen(function* () {
      const { customerId, id, ids } = yield* joint;
      const { id: other } = yield* World.addCustomer("Charles Babbage");
      const theirs = yield* invoiceFor(other, 1000);
      assert.strictEqual(yield* answerOf(gather(customerId, [theirs])), "NotFound");
      assert.strictEqual(yield* answerOf(viewOf(other, id)), "NotFound");
      assert.strictEqual(yield* answerOf(Payments.checkout({ customerId: other, id }, "stripe", computer)), "NotFound");
      assert.strictEqual(yield* answerOf(World.onAccount(other, Billing.payFromCredit(id))), "NotFound");
      yield* World.tell(paid(id, 6000));
      assert.strictEqual(yield* answerOf(gather(customerId, ids)), "invoice_not_unpaid");
    }),
  );

  test.effect("are put together by customers only if the operator wants that, and by staff at any time", () =>
    Effect.gen(function* () {
      yield* World.setRules({ jointPayments: false });
      const { email, id: customerId } = yield* World.addCustomer();
      const told = Effect.all([World.mailsOf("PaymentRequested"), World.mailsOf("PaymentShared")]);
      const ids = yield* Effect.forEach([1000, 2000], (amount) => invoiceFor(customerId, amount));
      assert.strictEqual(yield* answerOf(gather(customerId, ids)), "joint_payments_disabled");
      const terms = { invoices: ids, days: 30, isEnclosed: true } as const;
      const request = (recipient: Email | null) =>
        World.onAccount(customerId, PaymentLinks.request({ ...terms, recipient })).pipe(Effect.tap(() => World.work));
      const { id, until, url } = yield* request(null);
      assert.include(url, "/pay/");
      assert.strictEqual(until, "2025-02-14");
      World.isWith(yield* viewOf(customerId, id), { balance: World.dollars(3000) });
      assert.deepStrictEqual(yield* told, [0, 0]);
      // The customer pays it in their account, and anybody else with the link.
      yield* request(email);
      assert.deepStrictEqual(yield* told, [1, 0]);
      yield* request(Email.make("office@example.com"));
      assert.deepStrictEqual(yield* told, [1, 1]);
    }),
  );

  test.effect("wait together for a bank debit, and one mail says that it did not go through", () =>
    Effect.gen(function* () {
      const { customerId, id, ids } = yield* joint;
      const named = { payableId: id, reference: "debit-1" };
      yield* World.tell({ _tag: "Pending", ...named });
      const held = yield* Effect.forEach(ids, World.invoiceNow);
      assert.deepStrictEqual(
        Array.map(held, ({ hold }) => hold?._tag),
        ["Payment", "Payment", "Payment"],
      );
      assert.strictEqual(
        yield* answerOf(Payments.checkout({ customerId, id }, "stripe", computer)),
        "payment_under_way",
      );
      World.isWith(yield* viewOf(customerId, id), { ways: null });
      const failed = { _tag: "Failed", ...named, reason: "The account is closed." } as const;
      yield* World.tell(failed, failed);
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("PaymentFailed"), 1);
      World.isWith(yield* viewOf(customerId, id), { balance: World.dollars(6000) });
    }),
  );

  test.effect("take the credit and a saved payment method, beginning with what is due first", () =>
    Effect.gen(function* () {
      yield* World.setRules({ applyCredit: false });
      const { id: customerId } = yield* World.addCustomer();
      const late = yield* invoiceFor(customerId, 2000, CalendarDate.make("2025-01-25"));
      const early = yield* invoiceFor(customerId, 1000);
      const id = yield* gather(customerId, [late, early]);
      yield* World.onAccount(customerId, Ledger.grant(Amount.Amount.make(1500), { _tag: "Adjusted", note: "Gift" }));
      World.isWith((yield* viewOf(customerId, id)).ways ?? {}, { credit: 1500 });
      yield* World.onAccount(customerId, Billing.payFromCredit(id));
      World.isWith(yield* World.invoiceNow(early), { status: "paid", credit: 1000 });
      World.isWith(yield* World.invoiceNow(late), { status: "unpaid", credit: 500 });
      // What each of them got was one payment.
      const { fromCredit } = yield* viewOf(customerId, id);
      assert.deepStrictEqual(Array.map(fromCredit, Struct.get("amount")), [Amount.Amount.make(1500)]);
      assert.strictEqual(
        yield* answerOf(World.onAccount(customerId, Billing.payFromCredit(id))),
        "amount_exceeds_credit",
      );

      yield* World.addPayMethod(customerId);
      const [method] = yield* inquiry(ofAccount(customerId)(Payments.methods));
      const pay = Payments.pay({ customerId, id }, (yield* known(Effect.succeed(method))).id);
      yield* Effect.all([Effect.exit(pay), Effect.exit(pay)], { concurrency: "unbounded" });
      World.isWith(yield* World.invoiceNow(late), { status: "paid", paid: 1500 });
      assert.strictEqual(yield* World.creditOf(customerId), 0);
    }),
  );
});
