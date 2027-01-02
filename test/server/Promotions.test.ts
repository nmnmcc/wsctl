import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { addDays, CalendarDate } from "#domain/CalendarDate";
import type { Discount } from "#domain/Discount";
import { wholeOff, PromotionCode, type PromotionInput, type PromotionTrial } from "#domain/Promotions";
import { Rate } from "#domain/Rate";
import { CurrencyCode, Extension } from "#domain/Text";
import * as Currencies from "#server/Currencies";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { inquiry, known, operation } from "#server/Operation";
import * as Pricing from "#server/Pricing";
import * as Promotions from "#server/Promotions";
import * as PromotionSales from "#server/PromotionSales";
import * as PromotionTrials from "#server/PromotionTrials";
import * as Renewals from "#server/Renewals";
import * as Services from "#server/Services";

import * as World from "../support/world.ts";

const jpy = CurrencyCode.make("JPY");
const tenth: Discount = { _tag: "Percent", rate: Rate.make(10_000) };

const promotion = (values: Partial<PromotionInput> = {}): PromotionInput => ({
  code: PromotionCode.make("WINTER"),
  discount: tenth,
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
  ...values,
});
const add = (values: Partial<PromotionInput> = {}) => operation(Promotions.add(promotion(values)));
const list = (filter: Parameters<typeof Promotions.list>[0] = {}) =>
  Effect.map(inquiry(Promotions.list(filter)), Struct.get("entries"));

/** What an order would cost that somebody new places today, unless a test says otherwise. */
const trial = (values: Partial<PromotionTrial["promotion"]>, order: Partial<Omit<PromotionTrial, "promotion">>) =>
  inquiry(
    PromotionTrials.tryOut({
      promotion: { ...Struct.omit(promotion(), ["code", "maxUses", "notes", "oncePerCustomer"]), ...values },
      buyer: { _tag: "Newcomer", country: null, currency: World.usd },
      on: World.begin,
      products: [],
      domains: [],
      ...order,
    }),
  );

const code = (text: string) => PromotionCode.make(text);
const day = (text: string) => CalendarDate.make(text);
const money = (amount: number) => ({ amount: Amount.make(amount), currency: { code: World.usd, decimals: 2 } });
const lowered = (listed: number, off: number) => ({
  listed: Amount.make(listed),
  off: Amount.make(off),
  price: Amount.make(listed - off),
});

layer(World.layer, { buildPerTest: true })("Promotions", (test) => {
  test.effect("say where they stand, and are counted and found by it", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 }, values: { name: { en: "Starter" } } });
      const other = yield* World.addProduct({ prices: { monthly: 1000 }, values: { name: { en: "Business" } } });
      const running = yield* add({ products: [product], notes: "For the fair in Köln" });
      yield* add({ code: code("LATER"), startsOn: addDays(World.begin, 1), discount: { _tag: "FreeSetup" } });
      yield* add({ code: code("PAST"), endsOn: addDays(World.begin, -1) });
      yield* add({ code: code("ONCE"), maxUses: 1, products: [other] });
      const stopped = yield* add({ code: code("STOPPED") });
      yield* World.order(customer, { products: [World.cartProduct(other)], promotion: code("ONCE") });
      yield* operation(Promotions.stop(stopped, { isStopped: true }));

      assert.deepStrictEqual(
        Array.map(yield* list(), (one) => [one.code, one.standing]),
        [
          ["STOPPED", "stopped"],
          ["ONCE", "used_up"],
          ["PAST", "over"],
          ["LATER", "planned"],
          ["WINTER", "running"],
        ],
      );
      assert.deepStrictEqual(yield* inquiry(Promotions.counts({})), { all: 5, running: 1, planned: 1, ended: 3 });
      assert.deepStrictEqual(yield* inquiry(Promotions.counts({ kind: "Percent" })), {
        all: 4,
        running: 1,
        planned: 0,
        ended: 3,
      });
      const codes = (filter: Parameters<typeof list>[0]) => Effect.map(list(filter), Array.map(Struct.get("code")));
      assert.deepStrictEqual(yield* codes({ state: "ended" }), ["STOPPED", "ONCE", "PAST"]);
      assert.deepStrictEqual(yield* codes({ kind: "FreeSetup" }), ["LATER"]);
      // One that names no product is for each of them.
      assert.deepStrictEqual(yield* codes({ product }), ["STOPPED", "PAST", "LATER", "WINTER"]);
      const [entry] = yield* list({ search: "wint" });
      World.isWith(entry, { id: running, uses: 0, products: [{ en: "Starter" }] });
      assert.deepStrictEqual(yield* codes({ search: "koln" }), ["WINTER"]);
    }),
  );

  test.effect("are of no use once staff stop them, but keep what they promised", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const id = yield* add({ recurring: true });
      const cart = { products: [World.cartProduct(product)], promotion: PromotionCode.make("WINTER") };
      const { invoice } = yield* World.order(customer, cart);
      World.isWith(invoice, { total: 900 });
      yield* World.pay(invoice, "first");
      yield* World.work;

      yield* operation(Promotions.stop(id, { isStopped: true }));
      World.isWith(yield* Effect.flip(World.order(customer, cart)), { _tag: "Refused", rule: "promotion_over" });
      World.isWith(yield* inquiry(Promotions.view(id)), { standing: "stopped", uses: 1 });
      yield* World.liveThrough("2025-02-15");
      const [renewal] = yield* World.unpaid(customer);
      World.isWith(renewal, { total: 900 });

      yield* operation(Promotions.stop(id, { isStopped: false }));
      yield* World.order(customer, cart);
    }),
  );

  test.effect("take off an amount in each currency that has one", () =>
    Effect.gen(function* () {
      const { id: hers } = yield* World.addCustomer();
      const { id: his } = yield* World.addCustomer("Kenji", { currency: jpy });
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* operation(
        Writer.use((writer) =>
          writer.insert(tables.prices).values({
            productId: product,
            currency: jpy,
            cycle: "monthly",
            price: Amount.make(1500),
            setupFee: Amount.make(0),
          }),
        ),
      );
      const id = yield* add({ discount: { _tag: "Fixed", amounts: { [World.usd]: Amount.make(300) } } });
      const cart = { products: [World.cartProduct(product)], promotion: PromotionCode.make("WINTER") };
      World.isWith((yield* World.order(hers, cart)).invoice, { total: 700 });
      World.isWith(yield* Effect.flip(World.order(his, cart)), { _tag: "Refused", rule: "promotion_not_valid" });

      const amounts = { [World.usd]: Amount.make(300), [jpy]: Amount.make(400) };
      yield* operation(Promotions.edit(id, promotion({ discount: { _tag: "Fixed", amounts } })));
      World.isWith((yield* World.order(his, cart)).invoice, { total: 1100 });
    }),
  );

  test.effect("keep the currencies that they have amounts in as they are", () =>
    Effect.gen(function* () {
      const eur = CurrencyCode.make("EUR");
      const discount = { _tag: "Override", amounts: { [eur]: Amount.make(300) } } as const;
      World.isWith(yield* Effect.flip(add({ discount })), { rule: "reference_missing" });
      yield* operation(Currencies.add({ code: eur, decimals: 2, rate: 0.9 }));
      const id = yield* add({ discount });
      World.isWith(yield* Effect.flip(operation(Currencies.remove(eur))), { rule: "in_use" });
      World.isWith(yield* Effect.flip(operation(Currencies.edit(eur, { decimals: 0, rate: 0.9 }))), {
        rule: "currencies_decimals_final",
      });
      yield* operation(Promotions.edit(id, promotion()));
      yield* operation(Currencies.remove(eur));
    }),
  );

  test.effect("know what they brought in, what they took off, and for what", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const starter = yield* World.addProduct({ prices: { monthly: 1000 }, values: { name: { en: "Starter" } } });
      const business = yield* World.addProduct({ prices: { monthly: 2000 }, values: { name: { en: "Business" } } });
      const id = yield* add({ recurring: true, renewals: 2 });
      const unused = yield* add({ code: PromotionCode.make("UNUSED") });
      const buy = (product: typeof starter) =>
        World.order(customer, { products: [World.cartProduct(product)], promotion: PromotionCode.make("WINTER") });
      yield* World.pay((yield* buy(starter)).invoice, "one");
      yield* World.setDay("2025-01-17");
      yield* World.pay((yield* buy(starter)).invoice, "two");
      yield* World.work;
      // It is ordered, but not paid.
      yield* buy(business);
      // The same without the promotion counts for nothing.
      yield* World.order(customer, { products: [World.cartProduct(business)] });

      assert.deepStrictEqual(yield* inquiry(PromotionSales.incomes({})), [
        { id, income: money(1800), off: money(400) },
      ]);
      assert.deepStrictEqual(yield* inquiry(PromotionSales.incomes({ search: "unu" })), []);

      const use = yield* inquiry(PromotionSales.use(id));
      World.isWith(use, { income: money(1800), off: money(400), renewing: 2 });
      assert.deepStrictEqual(
        Array.map(use.sold, ({ income, off, orders, product }) => [product, orders, income.amount, off.amount]),
        [
          [{ en: "Starter" }, 2, 1800, 200],
          [{ en: "Business" }, 1, 0, 200],
        ],
      );
      assert.deepStrictEqual(use.span, {
        step: "day",
        parts: [
          { from: CalendarDate.make("2025-01-15"), orders: 1 },
          { from: CalendarDate.make("2025-01-16"), orders: 0 },
          { from: CalendarDate.make("2025-01-17"), orders: 2 },
        ],
      });
      World.isWith(yield* inquiry(PromotionSales.use(unused)), { sold: [], renewing: 0, income: money(0) });
    }),
  );

  test.effect("go on after their last renewal as long as the price is guaranteed", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* add({ recurring: true, renewals: 1 });
      const order = { products: [World.cartProduct(product)], promotion: PromotionCode.make("WINTER") };
      yield* World.pay((yield* World.order(customer, order)).invoice, "one");
      yield* World.work;
      const service = yield* Database.use(({ read }) => known(read.query.services.findFirst()));
      const priceGuaranteedUntil = CalendarDate.make("2025-03-15");
      yield* World.onAccount(customer, Services.update(service.id, { priceGuaranteedUntil }));
      yield* World.setDay("2025-04-10");
      yield* World.onAccount(customer, Renewals.invoice);
      const billed = Array.flatMap(yield* World.unpaid(customer), ({ items }) => items);
      assert.deepStrictEqual(
        Array.map(billed, ({ amount, periodStart }) => `${periodStart}: ${amount}`),
        ["2025-02-15: 900", "2025-03-15: 900", "2025-04-15: 1000"],
      );
    }),
  );

  test.effect("show the use of a long time by months", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const id = yield* add({ startsOn: CalendarDate.make("2024-11-20") });
      yield* World.order(customer, { products: [World.cartProduct(product)], promotion: PromotionCode.make("WINTER") });
      yield* World.setDay("2025-02-01");
      const { span } = yield* inquiry(PromotionSales.use(id));
      assert.strictEqual(span.step, "month");
      assert.deepStrictEqual(
        Array.map(span.parts, ({ from, orders }) => [from, orders]),
        [
          ["2024-11-01", 0],
          ["2024-12-01", 0],
          ["2025-01-01", 1],
          ["2025-02-01", 0],
        ],
      );
    }),
  );

  test.effect("are tried before they are there", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 }, values: { name: { en: "Starter" } } });
      const order = { products: [{ productId: product, cycle: "monthly", addons: [] }] } as const;
      const first = yield* trial({ recurring: true, renewals: 3 }, order);
      World.isWith(first, { rule: null, total: 900, taxes: [] });
      assert.deepStrictEqual(first.items, [
        {
          what: { _tag: "Product", name: { en: "Starter" }, cycle: "monthly" },
          setup: Amount.make(0),
          ...lowered(1000, 100),
        },
      ]);
      assert.deepStrictEqual(first.renewals, [
        { cycle: "monthly", times: 3, from: day("2025-02-15"), until: day("2025-04-15"), ...lowered(1000, 100) },
        { cycle: "monthly", times: null, from: day("2025-05-15"), until: null, ...lowered(1000, 0) },
      ]);
      const usual = {
        cycle: "monthly",
        times: null,
        from: day("2025-02-15"),
        until: null,
        ...lowered(1000, 0),
      } as const;
      assert.deepStrictEqual((yield* trial({}, order)).renewals, [usual]);
      // The first payment and three renewals, or no end at all.
      assert.strictEqual(wholeOff(first), 400);
      assert.isNull(wholeOff(yield* trial({ recurring: true }, order)));

      // Whatever keeps it from being used, the prices are there without it.
      const other = yield* trial({ cycles: ["annually"], recurring: true }, order);
      World.isWith(other, { rule: "promotion_other_cycle", total: 1000, renewals: [usual] });
      const another = yield* World.addProduct({ prices: { monthly: 1000 } });
      World.isWith(yield* trial({ products: [another] }, order), { rule: "promotion_other_products" });
      // Without a setup fee nothing is off, although another cycle may have one. So the store says it too.
      World.isWith(yield* trial({ discount: { _tag: "FreeSetup" } }, order), {
        rule: "promotion_other_cycle",
        total: 1000,
      });
    }),
  );

  test.effect("are tried as somebody would order on a day, and cost what the order does then", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id: customerId } = yield* World.addCustomer();
      const order = { products: [{ productId: product, cycle: "monthly", addons: [] }] } as const;
      const buyer = { _tag: "Customer", customerId } as const;
      const later = { startsOn: addDays(World.begin, 7), endsOn: addDays(World.begin, 9) };
      World.isWith(yield* trial(later, order), { rule: "promotion_not_begun", total: 1000 });
      World.isWith(yield* trial(later, { ...order, on: addDays(World.begin, 8) }), { rule: null, total: 900 });
      World.isWith(yield* trial(later, { ...order, on: addDays(World.begin, 10) }), { rule: "promotion_over" });

      const forNew = { newCustomersOnly: true };
      const tried = yield* trial(forNew, { ...order, buyer });
      World.isWith(tried, { rule: null, total: 900 });
      yield* add(forNew);
      const cart = { products: [World.cartProduct(product)], promotion: code("WINTER") };
      const { invoice } = yield* World.order(customerId, cart);
      assert.strictEqual(invoice?.total, tried.total);
      World.isWith(yield* trial(forNew, { ...order, buyer }), { rule: "promotion_new_customers", total: 1000 });
      World.isWith(yield* trial(forNew, order), { rule: null });
      World.isWith(yield* trial({ presentCustomersOnly: true }, order), { rule: "promotion_present_customers" });
    }),
  );

  test.effect("are tried with all that an order costs: taxes, setup fees, add-ons and the discount of a group", () =>
    Effect.gen(function* () {
      yield* operation(World.addTax(null, 19_000));
      yield* World.setRules({ taxes: true, taxInclusive: false });
      const { id: groupId } = yield* World.addGroup("Agencies", { discount: Rate.make(15_000) });
      const { id: customerId } = yield* World.addCustomer("Ada Lovelace", { groupId });
      const product = yield* World.addProduct({ prices: { monthly: 1234 } });
      const addon = yield* World.addAddon(product, 333, 499);
      const terms = {
        recurring: true,
        renewals: 2,
        discount: { _tag: "Percent", rate: Rate.make(33_000) },
      } as const;
      const tried = yield* trial(terms, {
        buyer: { _tag: "Customer", customerId },
        products: [{ productId: product, cycle: "monthly", addons: [addon] }],
      });
      yield* add(terms);
      const item = { ...World.cartProduct(product), addons: [{ productId: addon, quantity: 1 }] };
      const { invoice } = yield* World.order(customerId, { products: [item], promotion: code("WINTER") });
      assert.strictEqual(tried.total, invoice?.total);
      World.isWith(tried, { rule: null, taxInclusive: false });
      assert.lengthOf(tried.items, 2);
      yield* World.pay(invoice, "first");
      yield* World.work;

      // Each renewal costs before its taxes what the trial has said.
      const renewed = Effect.fnUntraced(function* (on: string) {
        yield* World.liveThrough(on);
        const [due] = yield* World.unpaid(customerId);
        if (due !== undefined) yield* World.pay(due, on);
        return due?.subtotal;
      });
      const [first, later] = tried.renewals;
      assert.strictEqual(yield* renewed("2025-02-15"), first?.price);
      assert.strictEqual(yield* renewed("2025-03-15"), first?.price);
      assert.strictEqual(yield* renewed("2025-04-15"), later?.price);
      World.isWith(first, { times: 2, from: "2025-02-15", until: "2025-03-15" });
      World.isWith(later, { times: null, from: "2025-04-15", until: null });
    }),
  );

  test.effect("are tried with domains", () =>
    Effect.gen(function* () {
      const com = Extension.make(".com");
      const subject = { _tag: "Domains", extensions: [], kinds: [], years: [] } as const;
      const item = { extension: com, kind: "register", years: 1 } as const;
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const both = { products: [{ productId: product, cycle: "monthly", addons: [] }], domains: [item] } as const;
      const found = yield* trial({ subject }, both);
      World.isWith(found, { rule: null });
      // It is for the domain only, whatever else is in the cart.
      const [service, domain] = found.items;
      assert.strictEqual(service?.off, 0);
      assert.strictEqual(domain?.off, Math.round((domain?.listed ?? 0) / 10));
      assert.lengthOf(found.renewals, 1);
      World.isWith(yield* trial({}, { domains: [item] }), { rule: "promotion_other_products" });
      World.isWith(yield* trial({ subject: { ...subject, kinds: ["transfer"] } }, { domains: [item] }), {
        rule: "promotion_other_domains",
      });
      World.isWith(yield* Effect.flip(trial({ subject }, { domains: [{ ...item, years: 9 }] })), {
        rule: "domain_not_offered",
      });
    }),
  );
});
