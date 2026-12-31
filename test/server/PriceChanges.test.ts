import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Exit, Order, Schema, Struct } from "effect";

import { Amount, zero } from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { agree } from "#domain/Discount";
import type { PriceChangeId, ProductId, ServiceId } from "#domain/Ids";
import {
  type GuaranteedPriceFilter,
  type PriceChange,
  PriceChangeDraft,
  PriceChangeOrder,
  PriceChangePreview,
  type PriceChangeSelection,
  type PriceChangeShare,
  PriceChangeView,
} from "#domain/PriceChanges";
import { ViewConditions } from "#domain/SavedViews";
import { HostName, Line } from "#domain/Text";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Domains from "#server/Domains";
import * as Mails from "#server/Mails";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OwnServices from "#server/OwnServices";
import * as PriceChanges from "#server/PriceChanges";
import * as PriceGuarantees from "#server/PriceGuarantees";
import * as Products from "#server/Products";
import * as Renewals from "#server/Renewals";
import * as SavedViews from "#server/SavedViews";
import * as Services from "#server/Services";
import * as Templates from "#server/Templates";

import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

/** Refuses what has more in it than its schema tells. */
const exact = { onExcessProperty: "error" } as const;

const services = { _tag: "Services", products: [], cycles: [], statuses: [] } as const;
const domains = { _tag: "Domains", extensions: [], years: [], statuses: [] } as const;
const exactly = (amount: number) => ({ price: { _tag: "Exactly", amount } }) as const;
const raised = (percent: number) => ({ _tag: "RaisedByShare", rate: percent * 1000, ending: null }) as const;

type Held = typeof PriceChange.cases.Held.Encoded;
type Written = typeof PriceChangeOrder.Encoded;
type Rest = Partial<Omit<Written, "change" | "count">>;

/** A change as it comes over the API: five percent more for everything in dollars, unless it says otherwise. */
const held = (values: Partial<Omit<Held, "_tag">> = {}): Held => ({
  _tag: "Held",
  of: services,
  currency: "USD",
  present: null,
  price: raised(5),
  ...values,
});

/** Another price by the month for a product, for everybody unless it says otherwise. */
const forProduct = (
  productId: ProductId,
  price: number,
  reach: typeof PriceChange.cases.Product.Encoded.reach = "everybody",
): Written["change"] => ({
  _tag: "Product",
  productId,
  prices: [{ currency: "USD", cycle: "monthly", price }],
  reach,
});

const orderOf = (change: Written["change"], count: number, rest: Rest = {}) =>
  Schema.decodeEffect(PriceChangeOrder)({
    change,
    count,
    day: World.begin,
    sparesUnlisted: false,
    sparesPromoted: false,
    notice: null,
    ...rest,
  });

const previewOf = (change: Written["change"], rest?: Rest) =>
  Effect.flatMap(orderOf(change, 0, rest), (terms) => inquiry(PriceChanges.preview(terms)));

/** What would change, as `count of customers: now > next × count`. */
const told = (values?: Partial<Omit<Held, "_tag">>) =>
  Effect.map(previewOf(held(values)), ({ count, customers, prices }) => [
    `${count} of ${customers}`,
    ...Array.map(prices, (price) => `${price.now.amount} > ${price.next.amount} × ${price.count}`),
  ]);

const plan = (change: Written["change"], count: number, rest?: Rest) =>
  Effect.flatMap(orderOf(change, count, rest), (order) => operation(PriceChanges.plan(order)));

const keep = (change: Written["change"], rest?: Rest) =>
  Effect.flatMap(orderOf(change, 0, rest), (order) => operation(PriceChanges.addDraft(Struct.omit(order, ["count"]))));

const edit = (id: PriceChangeId, change: Written["change"], count: number, rest?: Rest) =>
  Effect.flatMap(orderOf(change, count, rest), (order) => operation(PriceChanges.edit(id, order)));

const found = (selection: PriceChangeSelection) =>
  Effect.map(inquiry(PriceChanges.list(selection)), ({ entries }) => Array.map(entries, ({ id }) => id));

const guaranteed = (filter: GuaranteedPriceFilter) =>
  Effect.map(inquiry(PriceGuarantees.list(filter)), ({ entries, next }) => ({
    entries: Array.map(entries, ({ id, now }): ReadonlyArray<number | string> => [id, now.amount]),
    next,
  }));

const dayFrom = (text: string) => CalendarDate.CalendarDate.make(text);

const viewed = (id: Parameters<typeof PriceChanges.view>[0]) => inquiry(PriceChanges.view(id));

const priceOf = (service: ServiceId) =>
  Effect.map(World.serviceNow(service), ({ recurringAmount }): number => recurringAmount);

/** What the unpaid invoices of a customer ask for, line by line. */
const billed = (id: Parameters<typeof World.unpaid>[0]) =>
  Effect.map(
    World.unpaid(id),
    Array.flatMap(({ items }) => Array.map(items, ({ amount }): number => amount)),
  );

const storePrice = (id: ProductId) =>
  Effect.map(inquiry(Products.view(id)), ({ payment }) =>
    payment._tag === "Recurring" ? Array.map(payment.prices, ({ price }): number => price) : [],
  );

const fiveDaysBefore = { invoiceDaysBefore: { months: 5, years: 5, domains: 5 } } as const;

layer(World.layer, { buildPerTest: true })("New prices", (test) => {
  test.effect("are told before, and count for every period that begins on their day or later", () =>
    Effect.gen(function* () {
      yield* World.setRules(fiveDaysBefore);
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const small = yield* World.addProduct({ prices: { monthly: 1000, annually: 10_000 } });
      const big = yield* World.addProduct({ prices: { monthly: 1050 } });
      const own = yield* World.running(ada.id, small);
      const yearly = yield* World.running(ada.id, small, {}, "annually");
      const other = yield* World.running(bob.id, small);
      const large = yield* World.running(bob.id, big);
      const all = [own, yearly, other, large];

      yield* Schema.decodeEffect(Schema.toType(PriceChangePreview), exact)(yield* previewOf(held()));
      assert.deepStrictEqual(yield* told(), ["4 of 2", "1000 > 1050 × 2", "10000 > 10500 × 1", "1050 > 1103 × 1"]);
      const monthly = { of: { ...services, cycles: ["monthly"] } } as const;
      assert.deepStrictEqual(yield* told(monthly), ["3 of 2", "1000 > 1050 × 2", "1050 > 1103 × 1"]);
      World.isWith(yield* previewOf(held(monthly)), { unmoved: [{ reason: "term", count: 1 }] });
      assert.deepStrictEqual(yield* told({ of: { ...services, products: [big] } }), ["1 of 1", "1050 > 1103 × 1"]);
      assert.deepStrictEqual(yield* told({ present: 1000 }), ["2 of 2", "1000 > 1050 × 2"]);
      assert.deepStrictEqual(yield* told({ of: { ...services, statuses: ["suspended"] } }), ["0 of 0"]);
      // What costs what the store asks already is not among those that change.
      assert.deepStrictEqual(yield* told({ price: { _tag: "Listed" } }), ["0 of 0"]);

      yield* World.setDay("2025-02-12");
      yield* World.onAccount(ada.id, Renewals.invoice);
      const day = "2025-02-12";
      const id = yield* plan(held(monthly), 3, { day });
      yield* Schema.decodeEffect(Schema.toType(PriceChangeView), exact)(yield* viewed(id));
      World.isWith(yield* viewed(id), {
        state: "running",
        count: 3,
        customers: 2,
        begins: { first: "2025-02-15", last: "2025-03-15" },
        // Several prices change, so none of them stands for all.
        price: null,
        states: { planned: 3, applied: 0, dropped: 0 },
      });
      assert.deepStrictEqual(yield* Effect.forEach(all, (one) => priceOf(one.id)), [1000, 10_000, 1000, 1050]);
      const planned = { price: World.dollars(1050), from: CalendarDate.CalendarDate.make("2025-03-15") };
      World.isWith(yield* inquiry(Services.staffView(own.id)), { planned });
      World.isWith(yield* inquiry(ofAccount(ada.id)(OwnServices.view(World.contactOf(ada.id, ["services"]), own.id))), {
        later: { from: planned.from, prices: [{ cycle: "monthly", price: planned.price }] },
      });
      assert.deepStrictEqual(yield* billed(ada.id), [1000], "what is invoiced already stays");

      yield* World.onAccount(bob.id, Renewals.invoice);
      assert.deepStrictEqual(yield* billed(bob.id), [1050, 1103]);
      World.isWith(yield* viewed(id), { state: "running", states: { planned: 1, applied: 2, dropped: 0 } });

      yield* World.setDay("2025-03-12");
      yield* World.onAccount(ada.id, Renewals.invoice);
      assert.deepStrictEqual(yield* billed(ada.id), [1000, 1050]);
      assert.deepStrictEqual(yield* Effect.forEach(all, (one) => priceOf(one.id)), [1050, 10_000, 1050, 1103]);
      World.isWith(yield* viewed(id), { state: "done", states: { planned: 0, applied: 3, dropped: 0 } });
      assert.deepStrictEqual(yield* inquiry(PriceChanges.counts({})), {
        draft: 0,
        planned: 0,
        running: 0,
        done: 1,
        withdrawn: 0,
      });
    }),
  );

  test.effect("are not planned if something else would change than was told", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.running(id, product);
      assert.deepStrictEqual(yield* told(), ["1 of 1", "1000 > 1050 × 1"]);
      yield* World.running(id, product);
      World.isWith(yield* Effect.flip(plan(held(), 1)), { _tag: "Refused", rule: "price_change_outdated" });
      World.isWith(yield* Effect.flip(plan(held({ currency: "EUR" }), 0)), { rule: "price_change_empty" });
      World.isWith(yield* previewOf(held({ currency: "EUR" })), { unmoved: [{ reason: "currency", count: 2 }] });

      // Two who press at the same time do not raise the prices twice.
      const both = yield* Effect.all([Effect.exit(plan(held(), 2)), Effect.exit(plan(held(), 2))], {
        concurrency: "unbounded",
      });
      assert.lengthOf(Array.filter(both, Exit.isSuccess), 1);
      World.isWith(yield* previewOf(held()), { count: 0, unmoved: [{ reason: "planned", count: 2 }] });
    }),
  );

  test.effect("leave alone what is free, ended, about to end or the same", () =>
    Effect.gen(function* () {
      yield* World.setRules(fiveDaysBefore);
      const { id } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const free = yield* World.running(id, yield* World.addProduct({ prices: { monthly: 0 } }));
      const ended = yield* World.running(id, product);
      const service = yield* World.running(id, product);
      yield* World.onAccount(id, Effect.flatMap(Services.serviceOf(ended.id), Services.ended));
      assert.deepStrictEqual(yield* told(exactly(1200)), ["1 of 1", "1000 > 1200 × 1"]);
      assert.deepStrictEqual(yield* told(exactly(1000)), ["0 of 0"]);
      assert.deepStrictEqual(yield* told({ price: { _tag: "Lowered", amount: 1500, ending: null } }), [
        "1 of 1",
        "1000 > 0 × 1",
      ]);
      yield* World.onAccount(id, Services.update(service.id, { completesOn: World.begin }));
      World.isWith(yield* previewOf(held(exactly(1200))), {
        count: 0,
        unmoved: [
          { reason: "price", count: 1 },
          { reason: "ending", count: 1 },
        ],
      });
      // Who means what is free has to say so.
      assert.deepStrictEqual(yield* told({ ...exactly(100), present: 0 }), ["1 of 1", "0 > 100 × 1"]);
      yield* plan(held({ ...exactly(100), present: 0 }), 1);
      yield* World.setDay("2025-02-12");
      yield* World.onAccount(id, Renewals.invoice);
      assert.strictEqual(yield* priceOf(free.id), 100);
    }),
  );

  test.effect("are told to customers in time, once, with the reason", () =>
    Effect.gen(function* () {
      yield* World.setRules({ ...fiveDaysBefore, priceNoticeDays: 30 });
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.running(ada.id, product);
      yield* World.running(ada.id, product);
      yield* World.running(bob.id, product);
      const notice = { on: "2025-01-20", reason: { en: "Electricity costs more." }, templateId: null };
      World.isWith(yield* Effect.flip(plan(held(), 3, { notice, day: "2025-02-18" })), { rule: "price_notice_short" });
      const id = yield* plan(held(), 3, { notice, day: "2025-02-19" });
      World.isWith(yield* viewed(id), { state: "planned", noticedAt: null, notice });
      assert.strictEqual((yield* viewed(id)).mails.waiting, 2);
      yield* World.liveThrough("2025-01-19");
      assert.strictEqual(yield* World.mailsOf("PricesChanged"), 0);
      yield* World.liveThrough("2025-01-20");
      assert.strictEqual(yield* World.mailsOf("PricesChanged"), 2);
      yield* World.liveThrough("2025-01-21");
      assert.strictEqual(yield* World.mailsOf("PricesChanged"), 2, "nobody is told twice");
      assert.strictEqual((yield* viewed(id)).mails.waiting, 0);

      // The period that begins before the day costs what it did.
      yield* World.liveThrough("2025-02-12");
      assert.deepStrictEqual(yield* billed(bob.id), [1000]);
      yield* World.setDay("2025-03-12");
      yield* World.onAccount(bob.id, Renewals.invoice);
      assert.deepStrictEqual(yield* billed(bob.id), [1000, 1050]);
    }),
  );

  test.effect("can be edited until they begin, and are told anew to whoever was told before", () =>
    Effect.gen(function* () {
      yield* World.setRules({ ...fiveDaysBefore, priceNoticeDays: 30 });
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const small = yield* World.addProduct({ prices: { monthly: 1000 } });
      const large = yield* World.addProduct({ prices: { monthly: 2000 } });
      const own = yield* World.running(ada.id, small);
      const other = yield* World.running(bob.id, large);
      const reason = { en: "Electricity costs more." };
      const id = yield* plan(held(), 2, {
        notice: { on: "2025-01-20", reason, templateId: null },
        day: "2025-02-19",
        sparesUnlisted: true,
      });
      World.isWith(yield* viewed(id), { count: 2, sparesUnlisted: true, sparesPromoted: false });

      // What it is for itself is not planned already when it is asked about it, but is for any other change.
      const both = yield* orderOf(held({ price: raised(10) }), 2, { day: "2025-02-19" });
      World.isWith(yield* inquiry(PriceChanges.preview(both)), {
        count: 0,
        unmoved: [{ reason: "planned", count: 2 }],
      });
      World.isWith(yield* inquiry(PriceChanges.preview({ ...both, instead: id })), { count: 2, unmoved: [] });

      // Nobody was told yet, so nobody has to be.
      yield* edit(id, held({ price: raised(10) }), 2, { day: "2025-02-19" });
      World.isWith(yield* viewed(id), { state: "planned", count: 2, notice: null, sparesUnlisted: false });
      yield* World.liveThrough("2025-01-20");
      assert.strictEqual(yield* World.mailsOf("PricesChanged"), 0);

      yield* edit(id, held(), 2, { notice: { on: "2025-01-20", reason, templateId: null }, day: "2025-02-19" });
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("PricesChanged"), 2);
      yield* World.setDay("2025-01-25");
      const less = held({ of: { ...services, products: [small] }, price: raised(2) });
      World.isWith(yield* Effect.flip(edit(id, less, 1, { day: "2025-02-26" })), { rule: "price_notice_again" });
      const notice = { on: "2025-01-25", reason, templateId: null };
      World.isWith(yield* Effect.flip(edit(id, less, 1, { notice, day: "2025-02-19" })), {
        rule: "price_notice_short",
      });
      World.isWith(yield* Effect.flip(edit(id, less, 2, { notice, day: "2025-02-26" })), {
        rule: "price_change_outdated",
      });
      yield* edit(id, less, 1, { notice, day: "2025-02-26" });
      yield* World.work;
      World.isWith(yield* viewed(id), { state: "planned", count: 1, customers: 1, day: "2025-02-26", notice });
      assert.strictEqual(yield* World.mailsOf("PricesChanged"), 3, "only who has something of it is told");
      assert.strictEqual((yield* inquiry(Services.staffView(own.id))).planned?.price.amount, 1020);
      assert.isNull((yield* inquiry(Services.staffView(other.id))).planned);

      yield* World.setDay("2025-02-26");
      World.isWith(yield* Effect.flip(edit(id, held(), 2, { day: "2025-02-26" })), { rule: "price_change_begun" });
    }),
  );

  test.effect("can be withdrawn until they are paid for the first time", () =>
    Effect.gen(function* () {
      yield* World.setRules(fiveDaysBefore);
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const service = yield* World.running(customerId, product);
      const day = "2025-02-15";
      const first = yield* plan(held(), 1, { day });
      World.isWith(yield* viewed(first), {
        state: "planned",
        price: { now: World.dollars(1000), next: World.dollars(1050) },
      });
      yield* operation(PriceChanges.withdraw(first));
      World.isWith(yield* viewed(first), { state: "withdrawn", states: { planned: 0, applied: 0, dropped: 1 } });
      assert.isNull((yield* inquiry(Services.staffView(service.id))).planned);
      World.isWith(yield* Effect.flip(operation(PriceChanges.withdraw(first))), { rule: "price_change_begun" });

      // The invoice comes before its period, and with it the change has begun.
      const second = yield* plan(held(), 1, { day });
      yield* World.setDay("2025-02-12");
      yield* World.onAccount(customerId, Renewals.invoice);
      World.isWith(yield* Effect.flip(operation(PriceChanges.withdraw(second))), { rule: "price_change_begun" });
      World.isWith(yield* viewed(second), { state: "done" });
    }),
  );

  test.effect("are dropped for what gets another price, plan or customer, or ends before", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const other = yield* World.addProduct({ prices: { monthly: 1000 } });
      const [cheaper, larger, ended, suspended] = yield* Effect.all([
        World.running(customerId, product),
        World.running(customerId, product),
        World.running(customerId, product),
        World.running(customerId, product),
      ]);
      const id = yield* plan(held(), 4, { day: "2025-02-15" });
      yield* World.onAccount(customerId, Services.update(cheaper.id, { recurringAmount: agree(Amount.make(900)) }));
      yield* World.onAccount(customerId, Services.update(larger.id, { productId: other }));
      yield* World.onAccount(customerId, Effect.flatMap(Services.serviceOf(ended.id), Services.ended));
      yield* World.onAccount(customerId, Services.update(suspended.id, { notes: "Asked about the price." }));
      const { entries } = yield* inquiry(PriceChanges.entries(id, {}));
      assert.deepStrictEqual(
        Array.map(entries, ({ state, what }) => [what._tag === "Service" ? what.service.id : null, state]),
        [
          [cheaper.id, "dropped"],
          [larger.id, "dropped"],
          [ended.id, "dropped"],
          [suspended.id, "planned"],
        ],
      );
      assert.lengthOf((yield* inquiry(PriceChanges.entries(id, { state: "dropped" }))).entries, 3);
    }),
  );

  test.effect("of a product come into the store on their day, and into what waits to be published", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const usual = yield* World.running(customerId, product);
      const agreed = yield* World.running(customerId, product);
      yield* World.onAccount(customerId, Services.update(agreed.id, { recurringAmount: agree(Amount.make(700)) }));
      const day = "2025-02-10";
      World.isWith(yield* previewOf(forProduct(product, 1200), { day, sparesUnlisted: true }), {
        count: 1,
        unmoved: [{ reason: "unlisted", count: 1 }],
      });
      World.isWith(yield* previewOf(forProduct(product, 1200, "orders"), { day }), { count: 0 });
      World.isWith(yield* Effect.flip(plan(forProduct(product, 1000), 0, { day })), { rule: "price_change_empty" });

      const id = yield* plan(forProduct(product, 1200), 2, { day });
      // The price in the store stands for it, and not the one that was agreed with a customer.
      World.isWith(yield* viewed(id), { price: { now: World.dollars(1000), next: World.dollars(1200) } });
      const { entries } = yield* inquiry(PriceChanges.entries(id, {}));
      assert.deepStrictEqual(
        Array.map(entries, ({ next, now }): ReadonlyArray<number> => [now.amount, next.amount]),
        [
          [1000, 1200],
          [700, 900],
        ],
        "a service becomes as much dearer as its product",
      );
      yield* operation(Products.draft(product, { taxable: false, taxClassId: null }));
      const { payment } = yield* inquiry(Products.view(product));
      assert(payment._tag === "Recurring");
      yield* operation(
        Products.draft(product, {
          payment: {
            ...payment,
            prices: [
              ...payment.prices,
              { currency: World.usd, cycle: "annually", price: Amount.make(9000), setupFee: zero },
            ],
          },
        }),
      );
      assert.deepStrictEqual(yield* storePrice(product), [1000]);
      // Its time stays, as nobody has changed what they want.
      yield* operation(
        Products.publish(product, { parts: ["payment"], at: DateTime.makeUnsafe("2025-02-28T12:00:00Z") }),
      );
      yield* World.liveThrough(day);
      assert.deepStrictEqual(yield* storePrice(product), [1200]);
      yield* World.setDay("2025-03-01");
      yield* Products.orderPublications;
      yield* World.work;
      assert.deepStrictEqual(yield* storePrice(product), [1200, 9000]);
      assert.strictEqual(yield* priceOf(usual.id), 1200);
    }),
  );

  test.effect("can be what the store asks, whatever is spared, and leave alone what it does not have", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const { invoice } = yield* World.order(id, {
        domains: [World.cartDomain("one.com"), World.cartDomain("two.com")],
      });
      yield* World.pay(invoice, "1");
      yield* World.work;
      const listed = { of: domains, price: { _tag: "Listed" } } as const;
      assert.deepStrictEqual(yield* told(listed), ["0 of 0"]);
      yield* operation(
        Writer.use((writer) =>
          Effect.gen(function* () {
            yield* writer.update(tables.tldPrices).set({ renew: Amount.make(1700) });
            // Nobody can renew for two years there.
            yield* writer
              .update(tables.domains)
              .set({ years: 2 })
              .where(eq(tables.domains.name, HostName.make("two.com")));
          }),
        ),
      );
      const { recurringAmount: before } = yield* World.domainNow((yield* World.onlyDomain).id);
      const preview = yield* previewOf(held(listed), { sparesUnlisted: true });
      World.isWith(preview, { count: 1, unmoved: [{ reason: "unsold", count: 1 }] });
      assert.deepStrictEqual(
        Array.map(preview.prices, ({ next, now }): ReadonlyArray<number> => [now.amount, next.amount]),
        [[before, 1700]],
      );
    }),
  );

  test.effect("wait until the price of now is guaranteed no more, unless they are lower", () =>
    Effect.gen(function* () {
      yield* World.setRules(fiveDaysBefore);
      const { id } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const usual = yield* World.running(id, product);
      const spared = yield* World.running(id, product);
      const guarantee = (until: string | null) =>
        operation(
          Services.withOwnerOf(spared.id)(
            Effect.flatMap(Services.serviceOf(spared.id), (service) =>
              Services.revise(service, {
                priceGuaranteedUntil: until === null ? null : CalendarDate.CalendarDate.make(until),
              }),
            ),
          ),
        );
      const from = Effect.map(inquiry(Services.staffView(spared.id)), ({ planned }) => planned?.from);
      yield* guarantee("2025-03-15");

      World.isWith(yield* previewOf(held({ price: { _tag: "Lowered", amount: 100, ending: null } })), {
        guaranteed: 0,
        begins: { first: "2025-02-15", last: "2025-02-15" },
      });
      World.isWith(yield* previewOf(held()), {
        count: 2,
        guaranteed: 1,
        begins: { first: "2025-02-15", last: "2025-04-15" },
      });
      yield* plan(held(), 2);
      assert.strictEqual(yield* from, "2025-04-15");
      yield* guarantee("2025-05-20");
      assert.strictEqual(yield* from, "2025-06-15", "it follows what is guaranteed since");
      yield* guarantee(null);
      assert.strictEqual(yield* from, "2025-02-15");
      yield* guarantee("2025-03-15");

      const renewal = (day: string) =>
        Effect.gen(function* () {
          yield* World.setDay(day);
          yield* World.onAccount(id, Renewals.invoice);
          return [yield* priceOf(usual.id), yield* priceOf(spared.id)];
        });
      assert.deepStrictEqual(yield* renewal("2025-03-12"), [1050, 1000]);
      assert.deepStrictEqual(yield* renewal("2025-04-12"), [1050, 1050]);
      assert.deepStrictEqual(
        Array.sort(yield* billed(id), Order.Number),
        [1000, 1000, 1050, 1050, 1050, 1050],
        "both were billed three times, one of them twice at the price that it had",
      );
    }),
  );

  test.effect("can wait as a draft, which does nothing", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer("Ada");
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const service = yield* World.running(ada.id, product);
      const id = yield* keep(held(), { day: "2025-02-15" });
      World.isWith(yield* viewed(id), { state: "draft", count: 1, customers: 1, noticedAt: null });
      World.isWith(yield* inquiry(PriceChanges.counts({})), { draft: 1, planned: 0 });
      const { entries } = yield* inquiry(PriceChanges.list({ state: "draft" }));
      assert.deepStrictEqual(Array.map(entries, Struct.pick(["count", "id", "unreached"])), [
        { count: 1, id, unreached: 0 },
      ]);
      World.isWith(yield* inquiry(Services.staffView(service.id)), { planned: null });
      yield* World.liveThrough("2025-02-15");
      assert.strictEqual(yield* priceOf(service.id), 1000);
      World.isWith(yield* viewed(id), { state: "draft" });
      assert.strictEqual((yield* Effect.flip(operation(PriceChanges.withdraw(id))))._tag, "NotFound");

      // Its day has gone by meanwhile, and it is planned for another one.
      const draft = Schema.decodeEffect(PriceChangeDraft);
      const terms = { sparesPromoted: false, sparesUnlisted: false, notice: null } as const;
      const next = yield* draft({ ...terms, change: held(exactly(1200)), day: "2025-03-15" });
      yield* operation(PriceChanges.editDraft(id, next));
      yield* edit(id, held(exactly(1200)), 1, { day: "2025-03-15" });
      World.isWith(yield* viewed(id), { state: "planned", count: 1 });
      World.isWith(yield* inquiry(Services.staffView(service.id)), {
        planned: { price: World.dollars(1200), from: "2025-03-15" },
      });
      const planned = [PriceChanges.editDraft(id, next), PriceChanges.removeDraft(id)];
      for (const one of planned) assert.strictEqual((yield* Effect.flip(operation(one)))._tag, "NotFound");

      const other = yield* keep(held());
      yield* operation(PriceChanges.removeDraft(other));
      assert.strictEqual((yield* Effect.flip(viewed(other)))._tag, "NotFound");
    }),
  );

  test.effect("end as the operator likes, up where they rise and down where they fall", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      for (const price of [1000, 60]) yield* World.running(id, yield* World.addProduct({ prices: { monthly: price } }));
      assert.deepStrictEqual(yield* told({ price: { ...raised(5), ending: 90 } }), [
        "2 of 1",
        "1000 > 1090 × 1",
        "60 > 90 × 1",
      ]);
      assert.deepStrictEqual(yield* told({ price: { ...raised(5), ending: 0 } }), [
        "2 of 1",
        "1000 > 1100 × 1",
        "60 > 100 × 1",
      ]);
      // Nothing becomes free because no such price is below it.
      assert.deepStrictEqual(yield* told({ price: { _tag: "Lowered", amount: 10, ending: 90 } }), [
        "2 of 1",
        "1000 > 990 × 1",
        "60 > 50 × 1",
      ]);
    }),
  );

  test.effect("can be withdrawn until the day before the first invoice", () =>
    Effect.gen(function* () {
      yield* World.setRules(fiveDaysBefore);
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.running(ada.id, product);
      yield* World.running(ada.id, product);
      yield* World.running(bob.id, product);
      const day = "2025-02-15";
      const course = { invoicedOn: "2025-02-10", withdrawnUntil: "2025-02-09" };
      World.isWith(yield* previewOf(held(), { day }), {
        ...course,
        languages: 1,
        prices: [
          {
            months: 1,
            now: World.dollars(1000),
            next: World.dollars(1050),
            count: 3,
            customers: 2,
            monthly: { now: World.dollars(3000), next: World.dollars(3150) },
          },
        ],
      });
      const id = yield* plan(held(), 3, { day });
      World.isWith(yield* viewed(id), course);
      yield* World.setDay("2025-02-10");
      yield* World.onAccount(ada.id, Renewals.invoice);
      World.isWith(yield* viewed(id), { state: "running" });
      World.isWith(yield* previewOf(held(), { day: "2025-02-10" }), { invoicedOn: null, withdrawnUntil: null });
    }),
  );

  test.effect("name whom each of their numbers stands for", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const small = yield* World.addProduct({ prices: { monthly: 1000, annually: 10_000 } });
      const own = yield* World.running(ada.id, small);
      const yearly = yield* World.running(bob.id, small, {}, "annually");
      const question = Struct.omit(yield* orderOf(held({ of: { ...services, cycles: ["monthly"] } }), 0), [
        "count",
        "notice",
      ]);
      const named = (of: PriceChangeShare["of"]) =>
        Effect.map(
          inquiry(PriceChanges.share({ question, of })),
          Array.map(({ customer, months, now, what }) => [
            customer.id,
            what._tag === "Service" ? what.service.id : what.domain.id,
            months,
            now.amount,
          ]),
        );
      const { prices } = yield* inquiry(PriceChanges.preview(question));
      const [step] = prices;
      if (step === undefined) return assert.fail("nothing would change");
      assert.deepStrictEqual(yield* named({ _tag: "All" }), [[ada.id, own.id, 1, 1000]]);
      assert.deepStrictEqual(yield* named({ _tag: "Moved", ...step }), [[ada.id, own.id, 1, 1000]]);
      assert.deepStrictEqual(yield* named({ _tag: "Moved", ...step, next: step.now }), []);
      assert.deepStrictEqual(yield* named({ _tag: "Unmoved", reason: "term" }), [[bob.id, yearly.id, 12, 10_000]]);
      return assert.deepStrictEqual(yield* named({ _tag: "Unmoved", reason: "promoted" }), []);
    }),
  );

  test.effect("are found by product and by their day", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const small = yield* World.addProduct({ prices: { monthly: 1000 } });
      const big = yield* World.addProduct({ prices: { monthly: 2000 } });
      for (const product of [small, big]) yield* World.running(customerId, product);
      const ofBig = yield* plan(held({ of: { ...services, products: [big] } }), 1, { day: "2025-03-01" });
      const ofSmall = yield* plan(forProduct(small, 1100, "orders"), 0, { day: "2025-02-01" });
      assert.deepStrictEqual(yield* found({}), [ofSmall, ofBig]);
      assert.deepStrictEqual(yield* found({ productId: big }), [ofBig]);
      assert.deepStrictEqual(yield* found({ productId: small }), [ofSmall]);
      assert.deepStrictEqual(yield* found({ from: dayFrom("2025-02-02") }), [ofBig]);
      assert.deepStrictEqual(yield* found({ until: dayFrom("2025-02-01") }), [ofSmall]);
      World.isWith(yield* inquiry(PriceChanges.counts({ productId: big })), { planned: 1 });
      const filter = { productId: { allBut: small } };
      assert.deepStrictEqual(yield* found(filter), [ofBig]);
      const conditions = ViewConditions.cases.PriceChanges.make({ filter });
      assert.strictEqual(yield* inquiry(SavedViews.count(conditions)), 1);
    }),
  );

  test.effect("leave what is guaranteed in a list of its own, until its day", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { invoice } = yield* World.order(customerId, { domains: [World.cartDomain("one.com")] });
      yield* World.pay(invoice, "1");
      yield* World.work;
      const domain = yield* World.onlyDomain;
      const service = yield* World.running(customerId, product);
      yield* World.running(customerId, product);
      const until = CalendarDate.CalendarDate.make("2025-06-30");
      yield* World.onAccount(
        customerId,
        Effect.flatMap(Services.serviceOf(service.id), (one) => Services.revise(one, { priceGuaranteedUntil: until })),
      );
      yield* World.onAccount(
        customerId,
        Effect.flatMap(Domains.domainOf(domain.id), (one) => Domains.revise(one, { priceGuaranteedUntil: until })),
      );
      const both: ReadonlyArray<ReadonlyArray<number | string>> = [
        [service.id, 1000],
        [domain.id, domain.recurringAmount],
      ];
      assert.deepStrictEqual(yield* guaranteed({}), { entries: [...both], next: null });
      assert.deepStrictEqual(yield* guaranteed({ limit: 1 }), { entries: Array.take(both, 1), next: service.id });
      assert.deepStrictEqual(yield* guaranteed({ before: service.id }), { entries: Array.drop(both, 1), next: null });
      yield* World.setDay("2025-07-01");
      assert.deepStrictEqual(yield* guaranteed({}), { entries: [], next: null });
    }),
  );

  test.effect("wait for domains too", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const { invoice } = yield* World.order(id, { domains: [World.cartDomain("one.com")] });
      yield* World.pay(invoice, "1");
      yield* World.work;
      const domain = yield* World.onlyDomain;
      yield* operation(
        Domains.withOwnerOf(domain.id)(
          Effect.flatMap(Domains.domainOf(domain.id), (one) =>
            Domains.revise(one, { priceGuaranteedUntil: domain.nextInvoice }),
          ),
        ),
      );
      const { nextInvoice: next, years } = domain;
      const later = CalendarDate.addYears(next, years);
      World.isWith(yield* previewOf(held({ of: domains })), { guaranteed: 1, begins: { first: later, last: later } });
    }),
  );

  test.effect("are for domains too, by extension and years", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const { invoice } = yield* World.order(id, {
        domains: [World.cartDomain("one.com"), World.cartDomain("two.com")],
      });
      yield* World.pay(invoice, "1");
      yield* World.work;
      yield* operation(
        Writer.use((writer) =>
          writer
            .update(tables.domains)
            .set({ years: 2 })
            .where(eq(tables.domains.name, HostName.make("two.com"))),
        ),
      );
      const domain = yield* World.onlyDomain;
      World.isWith(yield* previewOf(held({ of: domains })), { count: 2, customers: 1 });
      World.isWith(yield* previewOf(held({ of: { ...domains, extensions: [".net"] } })), { count: 0 });
      World.isWith(yield* previewOf(held({ of: { ...domains, extensions: [".com"], years: [2] } })), { count: 1 });
      const single = {
        of: { ...domains, years: [domain.years] },
        price: { _tag: "Raised", amount: 100, ending: null },
      } as const;
      yield* plan(held(single), 1);
      const { planned } = yield* inquiry(Domains.staffView(domain.id));
      assert.deepStrictEqual(planned, {
        price: World.dollars(domain.recurringAmount + 100),
        from: domain.nextInvoice,
      });
      World.isWith(yield* World.domainNow(domain.id), { recurringAmount: domain.recurringAmount });
      yield* World.setDay(domain.nextInvoice);
      yield* World.onAccount(id, Renewals.invoice);
      World.isWith(yield* World.domainNow(domain.id), { recurringAmount: domain.recurringAmount + 100 });
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("The mail about a new price", (test) => {
  test.effect("is found in the log from the price that it tells of", () =>
    Effect.gen(function* () {
      const { email, id: customerId } = yield* World.addCustomer("Ada");
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.running(customerId, product);
      yield* Post.clear;
      const id = yield* plan(held(), 1, {
        notice: { on: World.begin, reason: {}, templateId: null },
        day: "2025-04-01",
      });
      yield* World.work;
      assert.deepStrictEqual(yield* Post.addressesWritten, [email]);
      const { entries } = yield* inquiry(PriceChanges.entries(id, {}));
      const { entries: log } = yield* inquiry(Mails.log({}));
      assert.deepStrictEqual(Array.map(entries, Struct.get("mail")), ["sent"]);
      assert.deepStrictEqual(Array.map(entries, Struct.get("mailId")), Array.map(log, Struct.get("id")));
    }),
  );

  test.effect("has the words of a template, if one is chosen", () =>
    Effect.gen(function* () {
      const { email, id: customerId } = yield* World.addCustomer("Ada");
      yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      const templateId = yield* operation(
        Templates.add({
          name: Line.make("Dearer"),
          topic: "Customer",
          drafts: { en: { subject: Line.make("Our power bill"), body: "Dear {{name}}, it grew." } },
        }),
      );
      const { templates } = yield* inquiry(PriceChanges.choices);
      assert.deepStrictEqual(templates, [{ id: templateId, name: "Dearer" }]);
      yield* Post.clear;
      const notice = { on: World.begin, reason: {}, templateId };
      yield* plan(held(), 1, { notice, day: "2025-04-01" });
      yield* World.work;
      const { subject, text } = yield* Post.letterTo(email);
      assert.strictEqual(subject, "Our power bill");
      assert.include(text, "it grew");
      const unknown = { ...notice, templateId: "01943f8e-0000-7000-8000-000000000000" };
      const refused = yield* Effect.flip(plan(held(), 0, { notice: unknown, day: "2025-04-01" }));
      assert.strictEqual(refused._tag, "NotFound");
    }),
  );
});
