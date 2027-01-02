import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, HashMap, Ref, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Cart } from "#domain/Cart";
import type { OrderWithdrawalView } from "#domain/ContractWithdrawals";
import type { Discount } from "#domain/Discount";
import type { CustomerId, OrderId } from "#domain/Ids";
import { OwnLanguage } from "#domain/Language";
import * as Markdown from "#domain/Markdown";
import { PayoutAccount } from "#domain/Payouts";
import { PromotionCode } from "#domain/Promotions";
import { Rate } from "#domain/Rate";
import { CountryCode, HostName } from "#domain/Text";
import * as Acceptance from "#server/Acceptance";
import * as ContractWithdrawals from "#server/ContractWithdrawals";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Ledger from "#server/Ledger";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as OwnDomains from "#server/OwnDomains";
import * as OwnServices from "#server/OwnServices";
import * as PayoutRequests from "#server/PayoutRequests";
import * as Pricing from "#server/Pricing";
import * as Promotions from "#server/Promotions";
import * as Quotes from "#server/Quotes";
import * as Selling from "#server/Selling";
import { withdrawalPage } from "#server/Site";
import * as Upgrades from "#server/Upgrades";
import * as WithdrawalRights from "#server/WithdrawalRights";
import * as Withdrawals from "#server/Withdrawals";

import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const europe = { countries: ["EU"], days: 14, text: {} };
const inBerlin = {
  country: CountryCode.make("DE"),
  area: "",
  locality: "Berlin",
  district: "",
  postcode: "10115",
};

const bank = PayoutAccount.make({ holder: "Ada Lovelace", number: "DE89370400440532013000", bank: "", bic: "" });

/** A private customer in Berlin, where private customers can withdraw for two weeks and pay a tax of a fifth. */
const consumer = Effect.gen(function* () {
  yield* World.setRules({ taxes: true, withdrawals: [europe] });
  yield* operation(World.addTax("DE", 20_000));
  return yield* World.addCustomer("Ada Lovelace", { address: inBerlin });
});

const nothing: Cart = {
  products: [],
  domains: [],
  renewals: [],
  renewedServices: [],
  renewedNames: [],
  promotion: null,
};

/** Orders as the customer does it on the pages, who has asked for it to begin at once or not. */
const place = (id: CustomerId, cart: Partial<Cart>, beginsAtOnce = false) =>
  World.onAccount(
    id,
    Orders.place({
      cart: { ...nothing, ...cart },
      registrant: World.registrant,
      gateway: null,
      notes: "",
      referrer: null,
      beginsAtOnce,
    }),
  ).pipe(World.asCustomer(id));

const view = (id: CustomerId, order: OrderId, parts?: ReadonlyArray<OrderWithdrawalView["parts"][number]["id"]>) =>
  inquiry(ofAccount(id)(ContractWithdrawals.view(order, parts === undefined ? {} : { parts })));

/** The owner of an account needs nothing else for what comes of it. */
const mayAll = () => Effect.void;

/** Withdraws from all that one can withdraw from in an order. */
const withdraw = Effect.fnUntraced(function* (id: CustomerId, order: OrderId) {
  const { parts } = yield* view(id, order);
  const open = Array.filter(parts, ({ standing }) => standing === "open");
  const [first, ...others] = Array.map(open, Struct.get("id"));
  return yield* World.onAccount(
    id,
    ContractWithdrawals.withdraw(order, { parts: [yield* known(Effect.succeed(first)), ...others] }, mayAll),
  ).pipe(World.asCustomer(id));
});

const overview = (id: CustomerId) => inquiry(ofAccount(id)(ContractWithdrawals.overview));

/** Pays through the processor that the tests have, which can pay back. */
const payOnline = (invoice: Pick<Ledger.Invoice, "customerId" | "id">, reference: string, amount: number) =>
  World.onAccount(
    invoice.customerId,
    Effect.gen(function* () {
      const now = yield* Ledger.invoiceOf(invoice.id);
      yield* Ledger.receive(now, { gateway: "stripe", reference, amount: Amount.Amount.make(amount) });
    }),
  );

const refunds = World.Outside.use(({ calls }) => Effect.map(Ref.get(calls), Array.filter(String.startsWith("refund"))));

const serviceOf = (order: OrderId) =>
  Effect.flatMap(Database, ({ read }) =>
    known(read.query.services.findFirst({ where: { orderId: order, parentId: { isNull: true } } })),
  );

/** A plan that customers pay for by the month, and for being set up. */
const plan = Effect.gen(function* () {
  const id = yield* World.addProduct({ prices: { monthly: 1000 }, values: { taxable: true, taxClassId: null } });
  yield* operation(
    Writer.use((writer) =>
      writer
        .update(tables.prices)
        .set({ setupFee: Amount.Amount.make(500) })
        .where(eq(tables.prices.productId, id)),
    ),
  );
  return id;
});

layer(World.layer, { buildPerTest: true })("A contract from which a private customer withdraws", (test) => {
  test.effect("costs them what they have used, if they had asked for it to begin", () =>
    Effect.gen(function* () {
      const { accounts } = yield* World.Outside;
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] }, true);
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      World.isWith(yield* serviceOf(order.id), { status: "active", begunOn: World.begin });

      yield* World.setDay("2025-01-20");
      const now = yield* view(id, order.id);
      World.isWith(now, { until: "2025-01-29", isOver: false, begins: "asked", name: "Ada Lovelace" });
      // Five days of 31 cost 161 of 1000, and what was done once to set it up costs its price.
      const [part] = now.parts;
      World.isWith(part, {
        kind: "service",
        standing: "open",
        paid: World.dollars(1800),
        setup: World.dollars(600),
        used: World.dollars(193),
        refund: World.dollars(1007),
      });

      const made = yield* withdraw(id, order.id);
      World.isWith(made, { order: order.number, refund: World.dollars(1007) });
      assert.strictEqual(yield* World.creditOf(id), 1007);
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "paid", paid: 1800, payable: 793, credit: -1007 });
      yield* World.work;
      World.isWith(yield* serviceOf(order.id), { status: "cancelled", terminatedOn: "2025-01-20" });
      assert.strictEqual(HashMap.size(yield* Ref.get(accounts)), 0);
      assert.strictEqual(yield* World.mailsOf("ContractWithdrawn"), 1);
      assert.strictEqual(yield* World.mailsOf("StaffContractWithdrawn"), 1);
      assert.strictEqual(yield* World.mailsOf("CreditNoteIssued"), 1);

      World.isWith(yield* inquiry(Orders.staffView(order.id)), { status: "cancelled" });
      assert.deepStrictEqual((yield* overview(id)).open, []);
      const again = World.onAccount(id, ContractWithdrawals.withdraw(order.id, { parts: [part!.id] }, mayAll));
      assert.strictEqual(yield* Desk.answerOf(again), "withdrawal_over");
    }),
  );

  test.effect("keeps of a setup fee what a promotion has left of it", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const productId = yield* plan;
      const keptWith = Effect.fnUntraced(function* (name: string, discount: Discount) {
        const code = PromotionCode.make(name);
        yield* operation(
          Promotions.add({
            code,
            discount,
            recurring: false,
            renewals: null,
            cycles: [],
            products: [],
            ...Pricing.unconditional,
            subject: { _tag: "Products" },
            startsOn: null,
            endsOn: null,
            maxUses: null,
            oncePerCustomer: false,
            newCustomersOnly: false,
            presentCustomersOnly: false,
            groups: [],
            notes: "",
          }),
        );
        const cart = { products: [World.cartProduct(productId)], promotion: code };
        const { invoice, order } = yield* place(id, cart, true);
        yield* World.pay(invoice, `transfer-${name}`);
        yield* World.work;
        const [part] = (yield* view(id, order.id)).parts;
        return Struct.pick(yield* known(Effect.succeed(part)), ["paid", "setup", "used", "refund"]);
      });
      // Nobody has used anything on the first day.
      assert.deepStrictEqual(yield* keptWith("FREESETUP", { _tag: "FreeSetup" }), {
        paid: World.dollars(1200),
        setup: World.dollars(0),
        used: World.dollars(0),
        refund: World.dollars(1200),
      });
      assert.deepStrictEqual(yield* keptWith("TENTH", { _tag: "Percent", rate: Rate.make(10_000) }), {
        paid: World.dollars(1620),
        setup: World.dollars(540),
        used: World.dollars(0),
        refund: World.dollars(1080),
      });
    }),
  );

  test.effect("costs nothing if nobody had asked for it to begin", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const productId = yield* plan;
      // Staff sell it, and the customer has not said that it is to begin.
      const { invoice, order } = yield* World.order(id, { products: [World.cartProduct(productId)] });
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      yield* World.setDay("2025-01-20");
      World.isWith(yield* view(id, order.id), { begins: "unasked" });
      World.isWith(yield* withdraw(id, order.id), { refund: World.dollars(1800) });
      assert.strictEqual(yield* World.creditOf(id), 1800);
    }),
  );

  test.effect("has not begun before the time is over, unless they ask for it", () =>
    Effect.gen(function* () {
      const { accounts } = yield* World.Outside;
      const { id } = yield* consumer;
      const productId = yield* plan;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(productId)] });
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      assert.strictEqual(HashMap.size(yield* Ref.get(accounts)), 0);
      World.isWith(yield* serviceOf(order.id), { status: "pending", begunOn: null });
      World.isWith(yield* view(id, order.id), { begins: "later", until: "2025-01-29" });

      yield* World.liveThrough("2025-01-29");
      World.isWith(yield* serviceOf(order.id), { status: "pending" });
      yield* World.liveThrough("2025-01-30");
      // They have all of the 31 days that they have paid for.
      World.isWith(yield* serviceOf(order.id), {
        status: "active",
        begunOn: "2025-01-30",
        nextDue: "2025-03-02",
      });
      assert.strictEqual(HashMap.size(yield* Ref.get(accounts)), 1);
      assert.strictEqual(yield* Desk.answerOf(withdraw(id, order.id)), "withdrawal_over");
      assert.deepStrictEqual((yield* overview(id)).open, []);
    }),
  );

  test.effect("tells everywhere on which day it begins while it waits, and counts all days from there", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const session = World.contactOf(id, ["services", "domains", "orders"]);
      const { invoice, order } = yield* place(id, {
        products: [World.cartProduct(yield* plan)],
        domains: [World.cartDomain("example.com")],
      });
      const seen = inquiry(ofAccount(id)(Orders.view(order.id)));
      const ordered = yield* seen;
      World.isWith(ordered, { status: "pending", waitsFor: 14, waitsUntil: null });
      World.isWith(ordered.services[0]?.billed ?? undefined, { period: null });
      yield* World.pay(invoice, "transfer-1");
      const { id: service } = yield* serviceOf(order.id);
      const { read } = yield* Database;
      const { id: domain } = yield* known(read.query.domains.findFirst({ where: { orderId: order.id } }));
      const waiting = { status: "pending", waitsUntil: "2025-01-30" } as const;

      const now = yield* seen;
      World.isWith(now, { status: "active", isUnderWay: true, waitsUntil: "2025-01-30" });
      World.isWith(now.next ?? undefined, { on: "2025-03-02" });
      World.isWith(now.services[0]?.billed?.period ?? undefined, { start: "2025-01-30", end: "2025-03-02" });
      World.isWith(now.domains[0]?.billed?.period ?? undefined, { start: "2025-01-30", end: "2026-01-30" });
      const own = yield* inquiry(ofAccount(id)(OwnServices.view(session, service)));
      World.isWith(own, waiting);
      // Its domain comes with it, so nobody has to lead that here.
      World.isWith(own.registration ?? undefined, { id: domain, ...waiting });
      World.isWith(yield* inquiry(ofAccount(id)(OwnDomains.view(session, domain))), waiting);
      const [listed] = (yield* inquiry(ofAccount(id)(Orders.list({})))).entries;
      World.isWith(listed, { waitsUntil: "2025-01-30" });

      yield* World.liveThrough("2025-01-30");
      World.isWith(yield* seen, { waitsUntil: null, waitsFor: null });
      World.isWith(yield* World.serviceNow(service), { status: "active", nextDue: "2025-03-02" });
    }),
  );

  test.effect("has all of its time whenever it is paid, and none twice if a payment is lost", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] });
      yield* World.onAccount(id, Acceptance.accept(order.id));
      const { id: service } = yield* serviceOf(order.id);
      // The next invoice comes a month after it begins, although nobody has paid for the first one.
      World.isWith(yield* World.serviceNow(service), { nextDue: "2025-01-15", nextInvoice: "2025-03-02" });
      yield* World.pay(invoice, "transfer-1");
      const paid = { status: "pending", nextDue: "2025-03-02", nextInvoice: "2025-03-02" };
      World.isWith(yield* World.serviceNow(service), paid);
      yield* World.onAccount(id, Withdrawals.withdraw(order.id, { endsRunning: false }));
      yield* World.onAccount(id, Withdrawals.reopen(order.id));
      yield* World.setDay("2025-01-20");
      yield* World.onAccount(id, Acceptance.accept(order.id));
      // The time to withdraw begins anew.
      World.isWith(yield* World.serviceNow(service), { nextInvoice: "2025-03-07" });
    }),
  );

  test.effect("begins as soon as they ask for it, and costs them from then on", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] });
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      const begin = World.onAccount(id, Acceptance.beginNow(order.id)).pipe(World.asCustomer(id));
      yield* World.setDay("2025-01-20");
      yield* begin;
      yield* World.work;
      World.isWith(yield* serviceOf(order.id), { status: "active", begunOn: "2025-01-20", nextDue: "2025-02-20" });
      assert.strictEqual(yield* Desk.answerOf(begin), "order_not_waiting");
      yield* World.setDay("2025-01-21");
      // One day of 31 costs 32 of 1000, and the fee was for what was done.
      World.isWith((yield* view(id, order.id)).refund, { total: World.dollars(1162) });
    }),
  );

  test.effect("is over before it has begun if they withdraw while it waits", () =>
    Effect.gen(function* () {
      const { accounts } = yield* World.Outside;
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] });
      yield* World.pay(invoice, "transfer-1");
      yield* World.setDay("2025-01-28");
      World.isWith(yield* withdraw(id, order.id), { refund: World.dollars(1800) });
      yield* World.liveThrough("2025-02-01");
      World.isWith(yield* serviceOf(order.id), { status: "cancelled" });
      assert.strictEqual(HashMap.size(yield* Ref.get(accounts)), 0);
    }),
  );

  test.effect("is not owed for any more if it was not paid", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] }, true);
      World.isWith(yield* view(id, order.id), { until: null, isOver: false });
      World.isWith(yield* withdraw(id, order.id), { refund: World.dollars(0) });
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "cancelled", payable: 0 });
      assert.strictEqual(yield* World.creditOf(id), 0);
    }),
  );

  test.effect("pays back the way that the money came, and once", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      yield* World.onAccount(id, Ledger.grant(Amount.Amount.make(300), { _tag: "Adjusted", note: "" }));
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] });
      const credit = yield* World.creditOf(id);
      assert.isAtMost(credit, 300);
      yield* payOnline(invoice, "card-1", 900);
      yield* World.pay(invoice, "transfer-1");
      assert.strictEqual(yield* World.creditOf(id), 0);

      const { refund } = yield* view(id, order.id);
      assert.deepStrictEqual(refund, {
        total: World.dollars(1800),
        provider: World.dollars(900),
        transfer: World.dollars(600),
        credit: World.dollars(300),
      });
      yield* withdraw(id, order.id);
      const { waiting: all } = yield* World.Outside;
      const jobs = Array.filter(yield* Ref.get(all), ({ job }) => job._tag === "Reimburse");
      assert.lengthOf(jobs, 1);
      yield* World.work;
      // It is the same job again, such as after a crash.
      yield* Effect.forEach(jobs, ({ job }) => World.handle(job, 2));
      yield* World.work;
      assert.deepStrictEqual(yield* refunds, ["refund card-1"]);
      // Nobody here sends what came by a transfer, so it is credit with what was paid with that.
      assert.strictEqual(yield* World.creditOf(id), 900);
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "refunded" });
    }),
  );

  test.effect("lets them have sent to a bank what they had paid with a transfer, and no other credit", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const own = Effect.map(inquiry(ofAccount(id)(PayoutRequests.own("credit"))), ({ offer, waiting }) => ({
        available: offer?.available.amount ?? null,
        waiting: Array.map(waiting, Struct.get("id")),
      }));
      const toBank = Effect.map(overview(id), (all) => all.toBank.amount);
      const send = (amount: number) =>
        World.onAccount(
          id,
          PayoutRequests.request("credit", { amount: Amount.Positive.make(amount), account: bank }),
        ).pipe(Desk.answerOf);
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] });
      yield* World.pay(invoice, "transfer-1");
      yield* World.onAccount(id, Ledger.grant(Amount.Amount.make(500), { _tag: "Adjusted", note: "" }));
      World.isWith(yield* own, { available: null });
      yield* withdraw(id, order.id);
      assert.strictEqual(yield* World.creditOf(id), 2300);
      World.isWith(yield* own, { available: 1800 });
      assert.strictEqual(yield* toBank, 1800);

      assert.strictEqual(yield* send(1801), "amount_exceeds_credit");
      assert.strictEqual(yield* send(800), "done");
      World.isWith(yield* own, { available: 1000 });
      const { id: request } = yield* known(
        Database.use(({ read }) => read.query.payoutRequests.findFirst({ columns: { id: true } })),
      );
      yield* operation(PayoutRequests.withOwnerOf(request)(PayoutRequests.decline(request, { reason: "" })));
      World.isWith(yield* own, { available: 1800 });
      assert.strictEqual(yield* send(1800), "done");
      World.isWith(yield* own, { available: null });
      assert.strictEqual(yield* toBank, 0);
      assert.strictEqual(yield* World.creditOf(id), 500);

      // An operator who sends credit sends all of it.
      yield* World.setRules({ creditPaidOut: true, withdrawals: [europe] });
      World.isWith(yield* own, { available: 500 });
    }),
  );

  test.effect("pays back what has come for an invoice that is not paid in full", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] }, true);
      yield* payOnline(invoice, "card-1", 700);
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "unpaid", paid: 700 });
      World.isWith((yield* view(id, order.id)).refund, { total: World.dollars(700), provider: World.dollars(700) });
      World.isWith(yield* withdraw(id, order.id), { refund: World.dollars(700) });
      yield* World.work;
      assert.deepStrictEqual(yield* refunds, ["refund card-1"]);
      assert.strictEqual(yield* World.creditOf(id), 0);
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "cancelled", payable: 0 });
    }),
  );

  test.effect("pays with what has come for the rest of an order first, and foretells to the cent what is left", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const productId = yield* World.addProduct({
        prices: { monthly: 333 },
        values: { taxable: true, taxClassId: null },
      });
      const { invoice, order } = yield* place(id, { products: Array.replicate(World.cartProduct(productId), 3) }, true);
      yield* payOnline(invoice, "card-1", 700);
      const { parts } = yield* view(id, order.id);
      const back = yield* Effect.forEach(
        parts,
        Effect.fnUntraced(function* ({ id: part }) {
          const { refund } = yield* view(id, order.id, [part]);
          const made = yield* World.onAccount(
            id,
            ContractWithdrawals.withdraw(order.id, { parts: [part] }, mayAll),
          ).pipe(World.asCustomer(id));
          assert.deepStrictEqual(made.refund, refund.total);
          yield* World.work;
          return { refund: made.refund.amount, status: (yield* World.invoiceNow(invoice.id)).status };
        }),
      );
      assert.deepStrictEqual(Array.map(back, Struct.get("status")), ["unpaid", "paid", "refunded"]);
      assert.strictEqual(Amount.sumAll(Array.map(back, Struct.get("refund"))), 700);
      assert.strictEqual(yield* World.creditOf(id), 0);
      assert.deepStrictEqual(yield* refunds, ["refund card-1", "refund card-1"]);
    }),
  );

  test.effect("can be withdrawn from in parts, which come to no more than all of it", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const productId = yield* World.addProduct({
        prices: { monthly: 333 },
        values: { taxable: true, taxClassId: null },
      });
      const { invoice, order } = yield* place(id, { products: Array.replicate(World.cartProduct(productId), 3) }, true);
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      yield* World.setDay("2025-01-22");
      const { parts, refund } = yield* view(id, order.id);
      const withdrawFrom = ([part]: ReadonlyArray<(typeof parts)[number]>) =>
        Effect.flatMap(known(Effect.succeed(part)), (one) =>
          World.onAccount(id, ContractWithdrawals.withdraw(order.id, { parts: [one.id] }, mayAll)).pipe(
            World.asCustomer(id),
          ),
        );
      const made = yield* Effect.forEach([0, 1, 2], (index) => withdrawFrom(Array.drop(parts, index)));
      const back = Amount.sumAll(Array.map(made, (each) => each.refund.amount));
      assert.strictEqual(back, refund.total.amount);
      assert.strictEqual(yield* World.creditOf(id), back);
      World.isWith(yield* World.invoiceNow(invoice.id), { credit: Amount.negate(back) });
      World.isWith(yield* inquiry(Orders.staffView(order.id)), { status: "cancelled" });
    }),
  );

  test.effect("ends once, however often somebody presses", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] }, true);
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      const { parts } = yield* view(id, order.id);
      const [part] = parts;
      const { id: one } = yield* known(Effect.succeed(part));
      const answers = yield* Effect.all(
        Array.replicate(
          Desk.answerOf(
            World.onAccount(id, ContractWithdrawals.withdraw(order.id, { parts: [one] }, mayAll)).pipe(
              World.asCustomer(id),
            ),
          ),
          3,
        ),
        { concurrency: "unbounded" },
      );
      assert.lengthOf(
        Array.filter(answers, (answer) => answer === "done"),
        1,
      );
      World.isWith(yield* World.invoiceNow(invoice.id), { credit: -1200 });
      assert.lengthOf((yield* overview(id)).made, 1);
    }),
  );

  test.effect("takes the add-ons of a service with it, also those that came later", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const productId = yield* plan;
      const addon = yield* World.addAddon(productId, 200, 0, "monthly", { taxable: true, taxClassId: null });
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(productId)] }, true);
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      const { id: parentId } = yield* serviceOf(order.id);
      const later = yield* place(id, { products: [{ ...World.cartProduct(addon), domain: null, parentId }] }, true);
      if (later.invoice.status === "unpaid") yield* World.pay(later.invoice, "transfer-2");
      yield* World.work;
      const { read } = yield* Database;
      const statesNow = Effect.map(
        read.query.services.findMany({ where: { customerId: id }, orderBy: { id: "asc" } }),
        Array.map(Struct.get("status")),
      );
      assert.deepStrictEqual(yield* statesNow, ["active", "active"]);
      yield* withdraw(id, order.id);
      yield* World.work;
      // No panel had anything to delete for the add-on.
      assert.sameMembers(yield* statesNow, ["terminated", "cancelled"]);
      // All that is left of what was paid on the same day is the fee.
      assert.strictEqual(yield* World.creditOf(id), 1200 + later.invoice.total);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The right to withdraw from a contract", (test) => {
  test.effect("is that of private customers where the operator grants it, for their own orders", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const cart = { products: [World.cartProduct(yield* plan)] };
      const own = yield* place(id, cart, true);
      const others = yield* Effect.forEach(
        [
          { address: inBerlin, company: "Lovelace GmbH", taxId: "" },
          { address: inBerlin, company: "", taxId: "DE136695976" },
          {
            company: "",
            taxId: "",
            address: { ...inBerlin, country: CountryCode.make("CH"), postcode: "8001", locality: "Zürich" },
          },
        ],
        (values) => World.addCustomer("Charles Babbage", values),
      );
      yield* Effect.forEach(others, (other) =>
        Effect.gen(function* () {
          const { order } = yield* place(other.id, cart);
          assert.isNull(order.withdrawal);
          assert.strictEqual(yield* Desk.answerOf(view(other.id, order.id)), "NotFound");
          assert.strictEqual(yield* Desk.answerOf(view(other.id, own.order.id)), "NotFound");
          assert.strictEqual(yield* Desk.answerOf(withdraw(other.id, own.order.id)), "NotFound");
        }),
      );
      // Whoever has given no address counts as somebody where the operator is.
      yield* World.setRules({ companyAddress: addressIn("FR"), withdrawals: [europe] });
      const somebody = yield* World.addCustomer("Grace Hopper");
      const { order } = yield* place(somebody.id, cart);
      World.isWith(order.withdrawal ?? undefined, { days: 14, begins: "later" });
    }),
  );

  test.effect("stays what it was when they ordered, whatever becomes of the rules", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const productId = yield* plan;
      const { order } = yield* place(id, { products: [World.cartProduct(productId)] }, true);
      yield* World.setRules({ withdrawals: [] });
      yield* operation(Writer.use((writer) => writer.update(tables.products).set({ withdrawable: "never" })));
      World.isWith((yield* view(id, order.id)).parts[0], { standing: "open" });
      const later = yield* place(id, { products: [World.cartProduct(productId)] });
      assert.isNull(later.order.withdrawal);
    }),
  );

  test.effect("is lost once a domain is registered, or stays if the operator wants that", () =>
    Effect.gen(function* () {
      const { domains } = yield* World.Outside;
      const { id } = yield* consumer;
      const order = (name: string, beginsAtOnce: boolean) =>
        Effect.gen(function* () {
          const placed = yield* place(id, { domains: [World.cartDomain(name)] }, beginsAtOnce);
          if (placed.invoice.status === "unpaid") yield* World.pay(placed.invoice, name);
          yield* World.work;
          return placed.order.id;
        });
      const registered = yield* order("ada.com", true);
      World.isWith((yield* view(id, registered)).parts[0], { kind: "domain", standing: "done" });
      // Nobody has told this registrar to get it, as the customer has not asked for that yet.
      const waiting = yield* order("lovelace.com", false);
      World.isWith((yield* view(id, waiting)).parts[0], { standing: "open" });
      yield* withdraw(id, waiting);
      yield* World.liveThrough("2025-02-03");
      assert.strictEqual(HashMap.size(yield* Ref.get(domains)), 1);

      yield* World.setRules({ withdrawals: [europe], withdrawalOfDomains: "throughout" });
      const kept = yield* order("byron.com", true);
      yield* withdraw(id, kept);
      const { read } = yield* Database;
      World.isWith(yield* read.query.domains.findFirst({ where: { orderId: kept } }), { status: "cancelled" });
      const todos = yield* read.query.todos.findMany();
      assert.isTrue(Array.some(todos, ({ title }) => String.includes("byron.com")(title)));

      yield* World.setRules({ withdrawals: [europe], withdrawalOfDomains: "never" });
      const { order: exempt } = yield* place(id, { domains: [World.cartDomain("annabella.com")] });
      assert.isNull(exempt.withdrawal);
    }),
  );

  test.effect("is asked about before what cannot wait, such as a renewal", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] }, true);
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      const { id: service } = yield* serviceOf(order.id);
      yield* World.setRules({ taxes: true, renewAhead: true, withdrawals: [europe] });
      assert.strictEqual(yield* Desk.answerOf(place(id, { renewedServices: [service] })), "begin_not_requested");
      const renewal = yield* place(id, { renewedServices: [service] }, true);
      yield* World.pay(renewal.invoice, "transfer-2");
      World.isWith((yield* view(id, renewal.order.id)).parts[0], { kind: "renewal", standing: "open" });
      World.isWith(yield* withdraw(id, renewal.order.id), { refund: World.dollars(1200) });
      World.isWith(yield* World.serviceNow(service), { status: "active", nextDue: "2025-02-15" });
    }),
  );

  test.effect("has a changed plan be what it was before", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const small = yield* plan;
      const large = yield* World.addProduct({
        prices: { monthly: 4100 },
        package: "large",
        values: { taxable: true, taxClassId: null },
      });
      yield* World.makeExchangeable(small, large);
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(small)] }, true);
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      const { id: service } = yield* serviceOf(order.id);
      const change = (beginsAtOnce: boolean) =>
        World.onAccount(
          id,
          Upgrades.order(service, { productId: large, cycle: "monthly", quantity: 1, choices: [], beginsAtOnce }),
        ).pipe(World.asCustomer(id));
      assert.strictEqual(yield* Desk.answerOf(change(false)), "begin_not_requested");
      const changed = yield* known(change(true));
      yield* World.pay({ customerId: id, id: changed.id }, "transfer-2");
      yield* World.work;
      World.isWith(yield* World.serviceNow(service), { productId: large, recurringAmount: 4100 });

      yield* World.setDay("2025-01-20");
      const { parts } = yield* view(id, changed.order);
      World.isWith(parts[0], { kind: "change", paid: World.dollars(3720), used: World.dollars(600) });
      World.isWith(yield* withdraw(id, changed.order), { refund: World.dollars(3120) });
      yield* World.work;
      World.isWith(yield* World.serviceNow(service), {
        status: "active",
        productId: small,
        recurringAmount: 1000,
        nextDue: "2025-02-15",
      });
      const { accounts } = yield* World.Outside;
      assert.deepStrictEqual(
        Array.map(Array.fromIterable(HashMap.values(yield* Ref.get(accounts))), Struct.get("package")),
        ["starter"],
      );
    }),
  );

  test.effect(
    "costs what they have used if staff noted with a quote that it was to begin, and nothing without that",
    () =>
      Effect.gen(function* () {
        const { id } = yield* consumer;
        const productId = yield* plan;
        const { read } = yield* Database;
        const acceptedWith = Effect.fnUntraced(function* (beginsAtOnce: boolean) {
          const quoteId = yield* Quotes.quoteOrder(id, {
            cart: { products: [World.cartProduct(productId)], domains: [], promotion: null },
            registrant: World.registrant,
            notes: "",
            referrer: null,
            recipient: null,
            note: "",
            days: 14,
            language: "en",
          }).pipe(World.asCustomer(id));
          const invoiceId = yield* operation(
            Quotes.acceptFor(quoteId, {
              version: 1,
              purchaseOrder: "",
              told: { way: "phone", name: "Ada Lovelace", on: World.begin, note: "" },
              due: null,
              notify: false,
              beginsAtOnce,
            }),
          );
          yield* World.pay({ customerId: id, id: invoiceId }, `transfer-${beginsAtOnce}`);
          yield* World.work;
          return yield* known(read.query.orders.findFirst({ where: { invoiceId } }));
        });
        const asked = yield* acceptedWith(true);
        const unasked = yield* acceptedWith(false);
        // They keep what they were told of their right, also if they are to get no mail about the quote.
        assert.strictEqual(yield* World.mailsOf("OrderConfirmation"), 2);
        yield* World.setDay("2025-01-20");
        World.isWith(yield* view(id, asked.id), { begins: "asked" });
        World.isWith((yield* view(id, asked.id)).refund, { total: World.dollars(1007) });
        World.isWith(yield* view(id, unasked.id), { begins: "unasked" });
        World.isWith((yield* view(id, unasked.id)).refund, { total: World.dollars(1800) });
      }),
  );

  test.effect("is told of with the price before anybody orders", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const own = yield* World.addProduct({ prices: { monthly: 1000 }, values: { withdrawable: "never" } });
      const [terms] = yield* inquiry(WithdrawalRights.terms("de"));
      World.isWith(terms, { days: 14, countries: ["EU"] });
      assert.include(terms?.text.text, "Widerrufsrecht");
      assert.include(terms?.text.text, "/withdrawals");
      const told = (productId: typeof own, withDomain = false) =>
        Effect.map(
          inquiry(
            ofAccount(id)(
              Selling.quote(
                {
                  products: [{ ...World.cartProduct(productId), addons: [], fees: null }],
                  domains: withDomain ? [{ ...World.cartDomain("ada.com"), fees: null }] : [],
                  reduction: null,
                },
                { language: "en" },
              ),
            ),
          ),
          Struct.get("withdrawal"),
        );
      const asked = { days: 14, begins: "choice", beginsOn: CalendarDate.make("2025-01-30") } as const;
      assert.deepStrictEqual(yield* told(yield* plan), { ...asked, unreserved: [], keepsSetup: true, exempt: [] });
      assert.deepStrictEqual(yield* told(own, true), {
        ...asked,
        unreserved: [HostName.make("ada.com")],
        keepsSetup: false,
        exempt: ["Plan 1"],
      });
      const withdrawal = yield* told(own);
      assert.deepStrictEqual(withdrawal, {
        days: 14,
        begins: "free",
        beginsOn: null,
        unreserved: [],
        keepsSetup: false,
        exempt: ["Plan 1"],
      });
    }),
  );

  test.effect("is explained in every language with a link that leads there and all marks of the model form", () =>
    Effect.gen(function* () {
      yield* World.setRules({ companyName: "Hosting *with* [stars]", withdrawals: [europe] });
      const { href } = yield* inquiry(withdrawalPage);
      yield* Effect.forEach(
        OwnLanguage.literals,
        Effect.fnUntraced(function* (language) {
          const [terms] = yield* inquiry(WithdrawalRights.terms(language));
          const { text } = yield* known(Effect.succeed(terms?.text));
          assert.deepStrictEqual(Markdown.linksOf(text), [href], language);
          const read = Markdown.plainOf(text);
          assert.include(read, "Hosting *with* [stars]");
          assert.notMatch(read, /\(\)|（）|\\|#/u, language);
        }),
        { discard: true },
      );
    }),
  );

  test.effect("is also that of whoever writes a letter, which staff note down by its day", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] }, true);
      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      const { id: service } = yield* serviceOf(order.id);
      const note = (informedOn: string) =>
        operation(
          Orders.withOwnerOf(order.id)(
            ContractWithdrawals.note(order.id, {
              parts: [service],
              informedOn: CalendarDate.make(informedOn),
            }),
          ),
        ).pipe(Desk.asAdmin(admin));
      const admin = yield* Desk.addAdmin("Grace");
      yield* World.setDay("2025-02-03");
      assert.strictEqual(yield* Desk.answerOf(note("2025-02-04")), "withdrawal_day");
      assert.strictEqual(yield* Desk.answerOf(note("2025-01-14")), "withdrawal_day");
      // It was sent in time, and has taken the post some days.
      World.isWith(yield* note("2025-01-20"), { refund: World.dollars(1007) });
      const { read } = yield* Database;
      World.isWith(yield* read.query.contractWithdrawals.findFirst(), {
        informedOn: "2025-01-20",
        said: {
          order: order.number,
          parts: ["Plan 1 · example.com"],
          name: "Ada Lovelace",
          email: "customer0@example.com",
        },
      });
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("The mails about a contract from which one can withdraw", (test) => {
  test.effect("tell when an order begins that waits, and not that it does once it is paid", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, {
        products: [World.cartProduct(yield* plan)],
        domains: [World.cartDomain("ada.com")],
      });
      yield* Post.clear;
      yield* Post.deliver({ _tag: "Customer", id }, { _tag: "OrderConfirmation", orderId: order.id });
      const { text: confirmed } = yield* Post.onlyLetter;
      assert.notInclude(confirmed, "once the payment has arrived");
      assert.include(confirmed, "Neither registered nor reserved until then: ada.com");
      yield* World.pay(invoice, "transfer-1");
      yield* Post.clear;
      yield* Post.deliver({ _tag: "Customer", id }, { _tag: "InvoicePaid", invoiceId: invoice.id });
      const { text: paid } = yield* Post.onlyLetter;
      assert.match(paid, /Starts on: 30 Jan 2025/u);
    }),
  );

  test.effect("tell the customer of the right with what they have asked for, and acknowledge what they have said", () =>
    Effect.gen(function* () {
      const { id } = yield* consumer;
      const { invoice, order } = yield* place(id, { products: [World.cartProduct(yield* plan)] }, true);
      yield* Post.deliver({ _tag: "Customer", id }, { _tag: "OrderConfirmation", orderId: order.id });
      const { text } = yield* Post.onlyLetter;
      assert.include(text, "I request that performance begin before the withdrawal period ends.");
      assert.include(text, "You have the right to withdraw from this contract within 14 days");
      assert.include(text, "Model withdrawal form");
      assert.include(text, "/withdrawals");

      // What the operator says instead means the same there as on the pages.
      yield* Post.clear;
      const own = { ...europe, text: { en: "## Changed your mind?\n\n**Write** to us." } };
      yield* World.setRules({ taxes: true, withdrawals: [own] });
      yield* Post.deliver({ _tag: "Customer", id }, { _tag: "OrderConfirmation", orderId: order.id });
      const { html, text: written } = yield* Post.onlyLetter;
      assert.include(written, "Changed your mind?\n\nWrite to us.");
      assert.include(html, "<strong>Write</strong> to us.");

      yield* World.pay(invoice, "transfer-1");
      yield* World.work;
      yield* Post.clear;
      yield* World.setDay("2025-01-20");
      const { id: withdrawalId } = yield* withdraw(id, order.id);
      yield* Post.deliver({ _tag: "Customer", id }, { _tag: "ContractWithdrawn", withdrawalId });
      const letter = yield* Post.onlyLetter;
      assert.include(letter.subject, order.number);
      for (const said of [
        "Customer: Ada Lovelace",
        "Withdrawn from: Plan 1 · example.com",
        "Submitted: 20 Jan 2025, 12:00 UTC",
        "Refund: US$10.07",
        "Refunded by: 3 Feb 2025",
      ]) {
        assert.include(letter.text, said);
      }
    }),
  );
});
