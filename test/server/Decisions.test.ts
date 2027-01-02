/** What plugins decide in place of wsctl: that it holds, is on record with who has decided it, and never happens unseen. */
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Layer, Number, Order, Ref, Schema, Struct } from "effect";
import { TestClock } from "effect/testing";

import * as Amount from "#domain/Amount";
import type { BundleInput, BundlePart } from "#domain/Bundles";
import { addDays } from "#domain/CalendarDate";
import type { Cart } from "#domain/Cart";
import type { BundleId, CustomerId, InvoiceId, OrderId, ProductId, ServiceId, TaxClassId } from "#domain/Ids";
import { type ModuleInput, ModuleName } from "#domain/Modules";
import { PromotionCode } from "#domain/Promotions";
import * as Rate from "#domain/Rate";
import * as Tax from "#domain/Tax";
import { Extension, Slug } from "#domain/Text";
import * as Decider from "#plugin/Decider";
import * as Failure from "#plugin/Failure";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import { Actor } from "#server/Actor";
import * as Affiliates from "#server/Affiliates";
import * as Billing from "#server/Billing";
import * as Bundles from "#server/Bundles";
import * as Connections from "#server/Connections";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as DecisionList from "#server/DecisionList";
import * as HeldOrders from "#server/HeldOrders";
import * as Logs from "#server/Logs";
import * as Modules from "#server/Modules";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Pricing from "#server/Pricing";
import * as Promotions from "#server/Promotions";
import * as Quotes from "#server/Quotes";
import * as ServiceChanges from "#server/ServiceChanges";
import * as Store from "#server/Store";
import { Tallies } from "#server/Tallies";
import * as TaxClasses from "#server/TaxClasses";
import * as TaxRules from "#server/TaxRules";
import * as Upgrades from "#server/Upgrades";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const units = (amount: number) => Amount.Amount.make(amount);
const inTenths = (amount: Amount.Amount, tenths: number) => Amount.scale(amount, tenths, 10);

const reason = (text: string) => ({ reason: { en: text } });

/** Wants to change something, which a decider may not. */
const meddling = Database.use((database) =>
  database.transaction(Effect.succeed({ price: Amount.zero, ...reason("It is free") })),
).pipe(Effect.orDie);

/** Takes for ever. */
const lingering = Effect.forever(TestClock.adjust("1 second"));

/** Rules of a house. Each test switches on those that it is about. */
const house = Plugin.make({
  name: "house",
  texts: {
    en: {
      about: "The rules of the house.",
      deciders: {
        "by-number": { label: "By number", about: "Many cost less.", settings: { from: { label: "From" } } },
        season: { label: "Season", about: "Half as much again.", settings: {} },
        counter: { label: "At the counter", about: "Something off.", settings: { amount: { label: "Amount" } } },
        handling: { label: "Handling", about: "Something more.", settings: { amount: { label: "Amount" } } },
        indulgence: { label: "Patience", about: "Ten days more.", settings: {} },
        steps: { label: "Steps", about: "More at first.", settings: {} },
        broken: {
          label: "Broken",
          about: "It never works.",
          settings: {
            how: {
              label: "How",
              options: {
                dies: "It dies",
                fails: "It fails",
                lingers: "It lingers",
                meddles: "It changes something",
                owes: "It answers less than nothing",
              },
            },
          },
        },
      },
    },
  },
  provides: {
    deciders: {
      "by-number": Decider.make({
        settings: Schema.Struct({ from: Setting.Number }),
        open: (rules) => Effect.succeed(rules),
        decides: {
          Product: ({ price, together }, { from }) =>
            Effect.succeed(together < from ? null : { price: inTenths(price, 9), ...reason("10% less for many") }),
          Domain: ({ first, together }, { from }) =>
            Effect.succeed(together < from ? null : { first: inTenths(first, 5), ...reason("Half for many") }),
          Change: ({ charge }) => Effect.succeed({ charge: inTenths(charge, 5), ...reason("Half for whoever stays") }),
        },
      }),
      season: Decider.make({
        settings: Schema.Struct({}),
        open: (rules) => Effect.succeed(rules),
        decides: {
          Product: ({ price }) => Effect.succeed({ price: inTenths(price, 15), ...reason("Everybody wants it") }),
        },
      }),
      counter: Decider.make({
        settings: Schema.Struct({ amount: Setting.Number }),
        open: (rules) => Effect.succeed(rules),
        decides: {
          Cart: ({ sum }, { amount }) =>
            Effect.succeed(sum === 0 ? null : { amount: units(-amount), ...reason("Taken off") }),
        },
      }),
      handling: Decider.make({
        settings: Schema.Struct({ amount: Setting.Number }),
        open: (rules) => Effect.succeed(rules),
        decides: {
          Cart: (_, { amount }) => Effect.succeed({ amount: units(amount), ...reason("Handling") }),
        },
      }),
      indulgence: Decider.make({
        settings: Schema.Struct({}),
        open: (rules) => Effect.succeed(rules),
        decides: {
          LateFee: ({ dueOn, today }) =>
            Effect.succeed(today < addDays(dueOn, 10) ? { until: addDays(dueOn, 10), ...reason("Ten days") } : null),
          Suspension: ({ dueOn, today }) =>
            Effect.succeed(
              dueOn !== null && today < addDays(dueOn, 10)
                ? { until: addDays(dueOn, 10), ...reason("Ten days") }
                : null,
            ),
        },
      }),
      steps: Decider.make({
        settings: Schema.Struct({}),
        open: (rules) => Effect.succeed(rules),
        decides: {
          Commission: ({ isRenewal, paid }) =>
            Effect.succeed({ earned: inTenths(paid, isRenewal ? 1 : 5), ...reason("Half at first, then a tenth") }),
        },
      }),
      broken: Decider.make({
        settings: Schema.Struct({ how: Setting.Choice(["dies", "fails", "lingers", "meddles", "owes"]) }),
        open: ({ how }) =>
          Effect.succeed(
            {
              dies: Effect.die(new Error("A mistake")),
              fails: Failure.refused("There is no such rule."),
              lingers: lingering,
              meddles: meddling,
              owes: Effect.succeed({ price: units(-1), ...reason("Less than nothing") }),
            }[how],
          ),
        decides: {
          Product: (_, answer) => answer,
          Commission: () => Failure.unreachable("The list is gone."),
          LateFee: () => Failure.unreachable("The list is gone."),
          Suspension: () => Failure.unreachable("The list is gone."),
        },
      }),
    },
  },
});

/** What a plugin was asked, in the order in which it was. */
class Heard extends Context.Service<Heard, Ref.Ref<ReadonlyArray<string>>>()("test/server/Decisions/Heard") {}

/** Notes what it is asked, and never has an answer. */
const listener = Effect.map(Heard, (heard) => {
  const note = (what: string) => () => Effect.as(Ref.update(heard, Array.append(what)), null);
  return Plugin.make({
    name: "listener",
    texts: {
      en: { about: "It listens.", deciders: { listener: { label: "Listener", about: "It listens.", settings: {} } } },
    },
    provides: {
      deciders: {
        listener: Decider.make({
          settings: Schema.Struct({}),
          open: (rules) => Effect.succeed(rules),
          decides: { Product: note("Product"), Domain: note("Domain"), Cart: note("Cart") },
        }),
      },
    },
  });
});

const named = (name: string) => ModuleName.make(name);

const use = (name: string, settings: ModuleInput["settings"] = {}, enabled = true) =>
  Modules.save("decider", { name: named(name), enabled, settings });

const decisions = Database.use(({ read }) => read.query.decisions.findMany({ orderBy: { id: "asc" } }));

/** Who has decided what for which reason, in the order in which it was. */
const onRecord = Effect.map(
  decisions,
  Array.map(({ by, decision, reason: { en } }): object => ({ by, decision, en })),
);

/** The lines of an invoice, by what they are and come to. */
const linesOf = (id: InvoiceId) =>
  Effect.map(inquiry(Billing.staffView(id)), ({ lines }) =>
    Array.map(lines, ({ amount, kind }): readonly [string, number] => [kind, amount]),
  );

const product = (price: number, name: string) =>
  World.addProduct({ prices: { monthly: price }, values: { name: { en: name } } });

const nothing = {
  products: [],
  domains: [],
  renewals: [],
  renewedServices: [],
  renewedNames: [],
  promotion: null,
} as const;

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }));
const Things = Schema.Array(
  Schema.Struct({
    price: between(0, 9999),
    quantity: between(1, 3),
    taxed: Schema.Literals(["no", "usual", "reduced"]),
  }),
).check(Schema.isMinLength(1), Schema.isMaxLength(4));
const rounding = { taxInclusive: Schema.Boolean, taxPerLine: Schema.Boolean };

/** Has one tax for everybody, whatever there was before. */
const setTax = Effect.fnUntraced(function* (rate: number) {
  yield* operation(Writer.use((writer) => writer.delete(tables.taxRules)));
  yield* World.addTax(null, rate);
});

/** Has what is of a new class be taxed at another rate. */
const reduceTax = Effect.fnUntraced(function* (rate: number) {
  const { read } = yield* Database;
  const taxClassId = yield* operation(
    Effect.flatMap(read.$count(tables.taxClasses), (count) =>
      TaxClasses.add({ name: `Books ${count}`, code: "", serviceCode: "" }),
    ),
  );
  yield* TaxRules.add({
    level: 1,
    name: { en: "Reduced" },
    taxClassId,
    country: null,
    area: null,
    source: { _tag: "Fixed", rate: Rate.Rate.make(rate) },
  });
  return taxClassId;
});

const failed = { _tag: "Refused", rule: "decision_failed" };

const percent = (part: number) => ({ _tag: "Percent" as const, rate: Rate.Rate.make(part * 1000) });

/** Puts a product for a month and a .com together, and answers the cart of whoever wants both. */
const together = Effect.fnUntraced(function* (
  {
    discounts: [ofProduct = null, ofDomain = null] = [],
    ...values
  }: Partial<BundleInput> & {
    readonly discounts?: ReadonlyArray<BundlePart["discount"]>;
  },
  taxClassId: TaxClassId | null = null,
) {
  const productId = yield* World.addProduct({
    prices: { monthly: 1000 },
    values: { name: { en: "Starter" }, taxClassId },
  });
  const count = yield* Database.use(({ read }) => read.$count(tables.bundles));
  const bundleId = yield* operation(
    Bundles.add({
      name: { en: "Good start" },
      slug: Slug.make(`start-${count}`),
      description: {},
      groupId: null,
      parts: [
        {
          content: { _tag: "Product", productId, cycle: "monthly", quantity: 1, choices: [], addons: [] },
          discount: ofProduct,
        },
        {
          content: { _tag: "Domain", extensions: [Extension.make(".com")], kinds: [], years: 1, extras: [] },
          discount: ofDomain,
        },
      ],
      sums: null,
      recurring: false,
      startsOn: null,
      endsOn: null,
      maxUses: null,
      ...values,
    }),
  );
  return { bundleId, cart: cartWith(bundleId, productId), slug: Slug.make(`start-${count}`) };
});

const cartWith = (bundleId: BundleId, productId: ProductId): Cart => ({
  ...nothing,
  products: [{ ...World.cartProduct(productId), domain: null, bundled: { bundleId, set: "a", part: 0 } }],
  domains: [{ ...World.cartDomain("one.com"), bundled: { bundleId, set: "a", part: 1 } }],
});

const costing = (amount: number) => ({ sums: { [World.usd]: units(amount) } });

/** Orders something twice for a month, and answers what is asked for it. */
const twice = Effect.fnUntraced(function* (customerId: CustomerId, price: number) {
  const productId = yield* World.addProduct({ prices: { monthly: price }, values: { quantities: "several" } });
  const { invoice } = yield* World.order(customerId, {
    products: [{ ...World.cartProduct(productId), domain: null, quantity: 2 }],
  });
  return { invoice, productId };
});

const servicesOf = (orderId: OrderId) =>
  Database.use(({ read }) => read.query.services.findMany({ where: { orderId }, orderBy: { id: "asc" } }));

/** What was decided about a record, for whoever asks. */
const about = (...[kind, id]: Parameters<typeof DecisionList.ofRecord>) =>
  inquiry(DecisionList.ofRecord(kind, id)).pipe(
    Effect.map(Array.map(({ decision: { _tag } }): string => _tag)),
    Effect.catchTag("NotFound", () => Effect.succeed(["not found"])),
  );

/** What a decision about the price of a product says that leaves its setup for nothing. */
const productDecision = (price: number, decided: number) => ({
  _tag: "Product",
  usual: { price, setup: 0 },
  decided: { price: decided, setup: 0 },
});

const changeTo = Effect.fnUntraced(function* (id: ServiceId, productId: ProductId) {
  const { choices, cycle, quantity } = yield* World.serviceNow(id);
  return { productId, cycle, quantity, choices };
});

layer(World.layer.pipe(Layer.provide(Layer.succeed(World.Others, [house]))), { buildPerTest: true })(
  "What a plugin decides",
  (test) => {
    test.effect("is the price of a product, which holds for its renewals and is on record", () =>
      Effect.gen(function* () {
        yield* use("by-number", { from: 2 });
        const { id: customerId } = yield* World.addCustomer();
        const { invoice } = yield* twice(customerId, 1000);
        assert.strictEqual(invoice.total, 1800);
        const fees = { usual: { price: 1000, setup: 0 }, decided: { price: 900, setup: 0 } };
        const one = { by: "by-number", en: "10% less for many", decision: { _tag: "Product", ...fees } };
        assert.deepStrictEqual(yield* onRecord, [one, one]);
        yield* World.pay(invoice, "first");
        yield* World.work;
        // Nobody asks for the price again of what is agreed.
        yield* use("by-number", { from: 2 }, false);
        yield* World.liveThrough("2025-02-01");
        assert.deepStrictEqual(
          Array.map(yield* World.unpaid(customerId), ({ total }): number => total),
          [1800],
        );
      }),
    );

    test.effect("is not asked for while it is switched off, and leaves alone what it says nothing to", () =>
      Effect.gen(function* () {
        const { id: customerId } = yield* World.addCustomer();
        yield* use("by-number", { from: 2 }, false);
        assert.strictEqual((yield* twice(customerId, 1000)).invoice.total, 2000);
        yield* use("by-number", { from: 3 });
        assert.strictEqual((yield* twice(customerId, 1000)).invoice.total, 2000);
        assert.deepStrictEqual(yield* onRecord, []);
      }),
    );

    test.effect("is what a promotion comes off, and what is paid once that is over", () =>
      Effect.gen(function* () {
        yield* use("by-number", { from: 1 });
        const { id: customerId } = yield* World.addCustomer();
        const productId = yield* product(1000, "Starter");
        yield* operation(
          Promotions.add({
            code: PromotionCode.make("HALF"),
            discount: { _tag: "Percent", rate: Rate.Rate.make(50_000) },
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
        const { invoice } = yield* World.order(customerId, {
          products: [World.cartProduct(productId)],
          promotion: PromotionCode.make("HALF"),
        });
        assert.strictEqual(invoice.total, 450);
        yield* World.pay(invoice, "first");
        yield* World.work;
        yield* World.liveThrough("2025-02-01");
        assert.deepStrictEqual(
          Array.map(yield* World.unpaid(customerId), ({ total }): number => total),
          [900],
        );
      }),
    );

    test.effect("is what domains cost that are ordered together, and not what they cost to renew", () =>
      Effect.gen(function* () {
        yield* use("by-number", { from: 2 });
        const { id: customerId } = yield* World.addCustomer();
        const { invoice } = yield* World.order(customerId, {
          domains: [World.cartDomain("one.com"), World.cartDomain("two.com")],
        });
        assert.strictEqual(invoice.total, 1200);
        const all = yield* Database.use(({ read }) => read.query.domains.findMany());
        assert.deepStrictEqual(
          Array.map(all, ({ firstAmount, recurringAmount }) => [firstAmount, recurringAmount] as const),
          [
            [600, 1200],
            [600, 1200],
          ],
        );
        assert.lengthOf(yield* decisions, 2);
      }),
    );

    test.effect("is what another plan costs for the time that is paid for", () =>
      Effect.gen(function* () {
        const { id: customerId } = yield* World.addCustomer();
        const small = yield* product(1000, "Small");
        const big = yield* product(4000, "Big");
        yield* World.makeExchangeable(small, big);
        const { id } = yield* World.running(customerId, small);
        const change = yield* changeTo(id, big);
        const usual = yield* World.onAccount(customerId, Upgrades.quote(id, change));
        yield* use("by-number", { from: 9 });
        const decided = yield* World.onAccount(customerId, Upgrades.quote(id, change));
        assert.strictEqual(usual.due.amount - decided.due.amount, 2000);
        yield* World.onAccount(customerId, Upgrades.order(id, change));
        assert.deepStrictEqual(yield* onRecord, [
          { by: "by-number", en: "Half for whoever stays", decision: { _tag: "Change", usual: 4000, decided: 2000 } },
        ]);
      }),
    );

    test.effect(
      "is what another plan costs and what add-ons do that come with it, on record with their one order",
      () =>
        Effect.gen(function* () {
          const { id: customerId } = yield* World.addCustomer();
          const small = yield* product(1000, "Small");
          const big = yield* product(4000, "Big");
          yield* World.makeExchangeable(small, big);
          const backups = yield* World.addAddon(big, 300, 0);
          const { id } = yield* World.running(customerId, small);
          yield* use("by-number", { from: 1 });
          const change = yield* changeTo(id, big);
          const wanted = { ...change, starts: "paid", addons: [{ productId: backups, quantity: 1 }] } as const;
          const invoice = yield* World.onAccount(customerId, ServiceChanges.decide(id, wanted));
          // A tenth less for each, and half of that for the plan, without what is left of the old one.
          assert(invoice !== undefined);
          assert.strictEqual(invoice.total, 270 + 1800 - 1000);
          const [addon] = yield* servicesOf(invoice.order);
          assert.deepStrictEqual(
            Array.map(yield* decisions, ({ decision, orderId, serviceId }): object => ({
              decision,
              orderId,
              serviceId,
            })),
            [
              { decision: productDecision(300, 270), orderId: invoice.order, serviceId: addon?.id },
              { decision: productDecision(4000, 3600), orderId: invoice.order, serviceId: id },
              { decision: { _tag: "Change", usual: 3600, decided: 1800 }, orderId: invoice.order, serviceId: id },
            ],
          );
        }),
    );

    test.effect("is taken off a cart, with its tax, for each thing its share", () =>
      Effect.gen(function* () {
        yield* World.setRules({ taxes: true });
        yield* World.addTax(null, 20_000);
        yield* use("counter", { amount: 500 });
        yield* use("handling", { amount: 100 });
        const { id: customerId } = yield* World.addCustomer();
        const productId = yield* product(3000, "Starter");
        const { invoice, order } = yield* World.order(customerId, {
          products: [{ ...World.cartProduct(productId), domain: null }],
          domains: [World.cartDomain("one.com")],
        });
        // 42.00 less 5.00, and 1.00 more, with a fifth of tax.
        World.isTaxed(invoice, 760, { subtotal: 3800, total: 4560 });
        assert.deepStrictEqual(yield* linesOf(invoice.id), [
          ["service", 3000],
          ["adjustment", -357],
          ["adjustment", 71],
          ["domain_register", 1200],
          ["adjustment", -143],
          ["adjustment", 29],
        ]);
        const [service] = yield* servicesOf(order.id);
        World.isWith(service, { firstAmount: 2714, recurringAmount: 3000 });
        assert.deepStrictEqual(yield* onRecord, [
          { by: "counter", en: "Taken off", decision: { _tag: "Cart", amount: -500 } },
          { by: "handling", en: "Handling", decision: { _tag: "Cart", amount: 100 } },
        ]);
      }),
    );

    test.effect("never takes more off a cart than it comes to", () =>
      Effect.gen(function* () {
        yield* use("counter", { amount: 100_000 });
        const { id: customerId } = yield* World.addCustomer();
        const { invoice } = yield* twice(customerId, 1000);
        World.isWith(invoice, { subtotal: 0, total: 0, status: "paid" });
        assert.deepStrictEqual(yield* onRecord, [
          { by: "counter", en: "Taken off", decision: { _tag: "Cart", amount: -2000 } },
        ]);
      }),
    );

    test.effect("is what a cart says it costs, and why", () =>
      Effect.gen(function* () {
        yield* use("counter", { amount: 500 });
        const productId = yield* product(3000, "Starter");
        const cart = { ...nothing, products: [{ ...World.cartProduct(productId), domain: null }] };
        const visitor = { language: "en", customerId: null, currency: World.usd } as const;
        const ask = inquiry(Store.quote(cart, visitor));
        const { adjustments, total } = yield* ask;
        assert.deepStrictEqual([adjustments, total], [[{ reason: "Taken off", amount: units(-500) }], units(2500)]);
        // Whoever only looks does not read which plugin it is. Staff find it in the log of calls.
        yield* use("broken", { how: "fails" });
        const guest = Effect.provideService(ask, Actor, { _tag: "Guest", ip: "192.0.2.1" });
        const [refused] = (yield* guest).products;
        assert.deepStrictEqual(refused?.refusal, { rule: "decision_failed" });
        yield* Tallies.use(({ write }) => write);
        const { entries } = yield* inquiry(Logs.calls({ only: "failed" }));
        World.isWith(entries[0], { module: "broken", action: "Product", failed: true });
      }),
    );

    test.effect("holds for a quote until that is accepted, whatever is decided by then", () =>
      Effect.gen(function* () {
        yield* use("by-number", { from: 1 });
        yield* use("counter", { amount: 500 });
        const { id: customerId } = yield* World.addCustomer();
        const productId = yield* product(3000, "Starter");
        const wanted = { ...nothing, products: [{ ...World.cartProduct(productId), domain: null }] };
        const id = yield* Quotes.quoteOrder(customerId, {
          cart: wanted,
          registrant: null,
          notes: "",
          referrer: null,
          recipient: null,
          note: "",
          days: 14,
          language: "en",
        }).pipe(World.asCustomer(customerId));
        const quote = yield* inquiry(ofAccount(customerId)(Quotes.view(id)));
        assert.deepStrictEqual(
          Array.map(quote.lines, ({ description, unitPrice }) => ({ description, unitPrice })),
          [
            { description: "Starter", unitPrice: units(2700) },
            { description: "Taken off – Starter", unitPrice: units(-500) },
          ],
        );
        yield* use("by-number", { from: 1 }, false);
        yield* use("counter", { amount: 900 });
        const invoiceId = yield* World.onAccount(
          customerId,
          Quotes.accept(id, { version: 1, purchaseOrder: "" }, Effect.void),
        );
        World.isWith(yield* World.invoiceNow(invoiceId), { total: 2200 });
        assert.deepStrictEqual(Array.map(yield* decisions, Struct.get("by")), ["by-number", "counter"]);
      }),
    );

    test.effect.prop(
      "leaves every invoice right in each sum, however much is taken off or added",
      {
        things: Things,
        less: between(0, 40_000),
        more: between(0, 5000),
        rate: between(0, 30_000),
        reduced: between(0, 30_000),
        ...rounding,
      },
      ({ less, more, rate, reduced, taxInclusive, taxPerLine, things }) =>
        Effect.gen(function* () {
          yield* World.setRules({ taxes: true, taxInclusive, taxPerLine });
          yield* setTax(rate);
          const reducedId = yield* reduceTax(reduced);
          yield* use("counter", { amount: less });
          yield* use("handling", { amount: more });
          const { id: customerId } = yield* World.addCustomer();
          const products = yield* Effect.forEach(things, ({ price, quantity, taxed }) =>
            Effect.map(
              World.addProduct({
                prices: { monthly: price },
                values: {
                  quantities: "several",
                  taxable: taxed !== "no",
                  taxClassId: taxed === "reduced" ? reducedId : null,
                },
              }),
              (productId) => ({ ...World.cartProduct(productId), domain: null, quantity }),
            ),
          );
          const cart = { ...nothing, products };
          const quoted = yield* inquiry(Store.quote(cart, { language: "en", customerId }));
          const { invoice, order } = yield* World.order(customerId, cart);
          assert.strictEqual(quoted.total, invoice.total);

          const usual = Number.sumAll(Array.map(things, ({ price, quantity }) => price * quantity));
          const wanted = Math.max(0, usual - less) + more;
          const { read } = yield* Database;
          const lines = yield* read.query.invoiceItems.findMany({ where: { invoiceId: invoice.id } });
          assert.strictEqual(Amount.sumAll(Array.map(lines, Struct.get("amount"))), wanted);
          assert.strictEqual(taxInclusive ? invoice.total : invoice.subtotal, wanted);
          assert.strictEqual(invoice.total, Amount.sum(invoice.subtotal, Tax.taxesOf(invoice)));
          // Each tax is charged on what is of its class, with what was added to that or taken off it.
          for (const [isReduced, classId] of [
            [true, reducedId],
            [false, null],
          ] as const) {
            const its = Array.filter(lines, ({ taxable, taxClassId }) => taxable && taxClassId === classId);
            const charged = Array.filter(invoice.charges, ({ name }) => (name.en === "Reduced") === isReduced);
            const on = Amount.sumAll(
              Array.flatMap(charged, ({ amount, base }) => (taxInclusive ? [base, amount] : [base])),
            );
            assert.strictEqual(on, Amount.sumAll(Array.map(its, Struct.get("amount"))));
            assert.isTrue(Array.every(charged, ({ amount, base }) => Math.min(amount, base) >= 0));
          }
          // Each service has cost what its own lines say, and that is never less than nothing.
          for (const { firstAmount, id } of yield* servicesOf(order.id)) {
            const own = Array.filter(lines, ({ serviceId }) => serviceId === id);
            assert.strictEqual(firstAmount, Amount.sumAll(Array.map(own, Struct.get("amount"))));
            assert.isAtLeast(firstAmount, 0);
          }
        }),
      { timeout: 120_000, arbitrary: { runs: 25 } },
    );

    test.effect("has to be decided, or nothing is sold", () =>
      Effect.gen(function* () {
        const { id: customerId } = yield* World.addCustomer();
        yield* Effect.forEach(["dies", "fails", "lingers", "meddles", "owes"], (how) =>
          Effect.gen(function* () {
            yield* use("broken", { how });
            // Only staff read who it was.
            World.isWith(yield* Effect.flip(twice(customerId, 1000)), { ...failed, detail: "Broken" });
          }),
        );
        const { read } = yield* Database;
        assert.lengthOf(yield* read.query.orders.findMany(), 0);
        assert.deepStrictEqual(yield* onRecord, []);
      }),
    );

    test.effect("is listed for staff, and stands with its order, its invoice and its service", () =>
      Effect.gen(function* () {
        yield* use("by-number", { from: 1 });
        yield* use("counter", { amount: 500 });
        yield* use("handling", { amount: 100 }, false);
        const { id: customerId } = yield* World.addCustomer();
        const { invoice, order } = yield* World.order(customerId, {
          products: [{ ...World.cartProduct(yield* product(3000, "Starter")), domain: null }],
        });
        const { entries } = yield* inquiry(DecisionList.list({}));
        const said = Array.map(entries, ({ by, decision: { _tag }, order: its }) => [by, _tag, its?.number]);
        assert.deepStrictEqual(said, [
          ["counter", "Cart", order.number],
          ["by-number", "Product", order.number],
        ]);
        const first = yield* inquiry(DecisionList.list({ limit: 1 }));
        const next = yield* known(Effect.succeed(first.next ?? undefined));
        const rest = yield* inquiry(DecisionList.list({ before: next }));
        assert.deepStrictEqual([...first.entries, ...rest.entries], entries);
        const some = yield* inquiry(DecisionList.list({ point: "Cart", by: named("by-number") }));
        assert.lengthOf(some.entries, 0);

        const [service] = yield* servicesOf(order.id);
        const ada = yield* Desk.addAdmin("Ada");
        const clerk = yield* Desk.addClerk("Grace", ["orders"]);
        assert.deepStrictEqual(yield* about("Order", order.id).pipe(Desk.asAdmin(ada)), ["Cart", "Product"]);
        assert.deepStrictEqual(yield* about("Invoice", invoice.id).pipe(Desk.asAdmin(ada)), ["Cart", "Product"]);
        assert.deepStrictEqual(yield* about("Service", service?.id ?? "").pipe(Desk.asAdmin(ada)), ["Product"]);
        assert.deepStrictEqual(yield* about("Order", order.id).pipe(Desk.asAdmin(clerk)), ["Cart", "Product"]);
        assert.deepStrictEqual(yield* about("Invoice", invoice.id).pipe(Desk.asAdmin(clerk)), ["not found"]);
      }),
    );

    test.effect("is in use as long as nothing is wrong, and failing for a day once it did not come", () =>
      Effect.gen(function* () {
        const state = Effect.map(
          inquiry(Connections.account("decider", named("broken"))),
          ({ standing }) => standing?.state,
        );
        yield* use("broken", { how: "fails" });
        assert.strictEqual(yield* state, "on");
        const { id: customerId } = yield* World.addCustomer();
        World.isWith(yield* Effect.flip(twice(customerId, 1000)), failed);
        World.isWith(yield* Effect.flip(twice(customerId, 2000)), failed);
        yield* Tallies.use(({ write }) => write);
        assert.strictEqual(yield* state, "failing");
        // However often it was asked in between, it stands there once, with whose order it was.
        const { entries } = yield* inquiry(Logs.calls({ only: "failed" }));
        assert.deepStrictEqual(
          Array.map(entries, ({ customer }) => customer?.id),
          [customerId],
        );
        yield* World.setDay("2025-01-17");
        assert.strictEqual(yield* state, "on");
      }),
    );

    test.effect("is said to be decided by whom, whether or not they are switched on", () =>
      Effect.gen(function* () {
        yield* use("counter", { amount: 500 });
        yield* use("handling", { amount: 100 }, false);
        const { id: customerId } = yield* World.addCustomer();
        yield* World.order(customerId, { products: [World.cartProduct(yield* product(3000, "Starter"))] });
        yield* World.setDay("2025-02-13");
        const cart = Effect.map(inquiry(DecisionList.points), (all) =>
          Array.map(
            Array.flatMap(all, ({ modules, point }) => (point === "Cart" ? modules : [])),
            ({ count, enabled, name }) => [name, enabled, count],
          ),
        );
        assert.deepStrictEqual(yield* cart, [
          ["order-volume", false, 0],
          ["counter", true, 1],
          ["handling", false, 0],
        ]);
        yield* World.setDay("2025-02-15");
        assert.deepStrictEqual(yield* cart, [
          ["order-volume", false, 0],
          ["counter", true, 0],
          ["handling", false, 0],
        ]);
      }),
    );

    test.effect("lets a late fee and a suspension wait until a day, and then no longer", () =>
      Effect.gen(function* () {
        yield* World.setRules({ lateFee: { after: 2, fee: { _tag: "Fixed", amount: 250 }, minimum: null } });
        yield* use("indulgence");
        const { id: customerId } = yield* World.addCustomer();
        const { id } = yield* World.running(customerId, yield* product(1000, "Starter"));
        yield* World.liveThrough("2025-02-01");
        yield* World.liveThrough("2025-02-20");
        const [invoice] = yield* World.unpaid(customerId);
        const { id: invoiceId } = yield* known(Effect.succeed(invoice));
        World.isWith(yield* World.invoiceNow(invoiceId), { lateFeeAdded: false, payable: 1000 });
        World.isWith(yield* World.serviceNow(id), { status: "active", spareUntil: "2025-02-24" });
        const day = "2025-02-25";
        const kept = [
          { by: "indulgence", en: "Ten days", decision: { _tag: "LateFee", until: day } },
          { by: "indulgence", en: "Ten days", decision: { _tag: "Suspension", until: day } },
        ];
        assert.sameDeepMembers([...(yield* onRecord)], kept);
        // Until then nobody asks again.
        yield* World.liveThrough("2025-02-24");
        assert.lengthOf(yield* decisions, 2);
        yield* World.liveThrough(day);
        World.isWith(yield* World.invoiceNow(invoiceId), { lateFeeAdded: true, payable: 1250 });
        World.isWith(yield* World.serviceNow(id), { status: "suspended" });
      }),
    );

    test.effect("leaves a fee and a suspension for the next day while it cannot be decided", () =>
      Effect.gen(function* () {
        yield* World.setRules({ lateFee: { after: 2, fee: { _tag: "Fixed", amount: 250 }, minimum: null } });
        const { id: customerId } = yield* World.addCustomer();
        const { id } = yield* World.running(customerId, yield* product(1000, "Starter"));
        yield* World.liveThrough("2025-02-01");
        yield* use("broken", { how: "fails" });
        yield* World.setDay("2025-02-20");
        assert.strictEqual(yield* World.dailyWork, 2);
        const [invoice] = yield* World.unpaid(customerId);
        World.isWith(invoice, { lateFeeAdded: false, payable: 1000 });
        World.isWith(yield* World.serviceNow(id), { status: "active" });
        yield* use("broken", { how: "fails" }, false);
        yield* World.liveThrough("2025-02-21");
        World.isWith(yield* World.serviceNow(id), { status: "suspended" });
      }),
    );

    test.effect("is what an affiliate earns, a little later if it could not be decided at once", () =>
      Effect.gen(function* () {
        yield* World.setRules({ affiliates: true });
        const { id: seller } = yield* World.addCustomer("Seller");
        const code = "seller";
        yield* World.onAccount(seller, Affiliates.join({ code }));
        const { id: customerId } = yield* World.addCustomer("Buyer");
        const cart = { products: [World.cartProduct(yield* product(1000, "Starter"))] };
        yield* use("steps");
        const first = yield* World.order(customerId, cart, code);
        yield* World.pay(first.invoice, "first");
        yield* World.work;
        const { read } = yield* Database;
        const earned = Effect.map(
          read.query.commissions.findMany({ orderBy: { id: "asc" } }),
          Array.map(({ earned: amount, price, rate }): object => ({ amount, price, rate })),
        );
        assert.deepStrictEqual(yield* earned, [{ amount: 500, price: null, rate: null }]);
        assert.deepStrictEqual(yield* onRecord, [
          {
            by: "steps",
            en: "Half at first, then a tenth",
            decision: { _tag: "Commission", usual: 100, decided: 500 },
          },
        ]);
        yield* use("steps", {}, false);
        yield* use("broken", { how: "fails" });
        yield* World.liveThrough("2025-02-01");
        const [second] = yield* World.unpaid(customerId);
        const { id: renewal } = yield* known(Effect.succeed(second));
        yield* World.pay({ customerId, id: renewal }, "second");
        World.isWith(yield* World.invoiceNow(renewal), { status: "paid" });
        assert.lengthOf(yield* earned, 1);
        yield* use("broken", { how: "fails" }, false);
        yield* use("steps");
        yield* World.work;
        assert.deepStrictEqual(yield* earned, [
          { amount: 500, price: null, rate: null },
          { amount: 100, price: null, rate: null },
        ]);
      }),
    );
  },
);

const withListener = World.layer.pipe(
  Layer.provide(
    Layer.effect(
      World.Others,
      Effect.map(listener, (one) => [house, one]),
    ),
  ),
  Layer.provideMerge(Layer.effect(Heard, Ref.make<ReadonlyArray<string>>([]))),
);

layer(withListener, { buildPerTest: true })("A bundle whose parts cost what a plugin decides", (test) => {
  const guest = { language: "en", customerId: null, currency: World.usd } as const;
  const quoted = (cart: Cart) => inquiry(Store.quote(cart, guest));

  test.effect("costs its sum, divided by what each part would cost by itself", () =>
    Effect.gen(function* () {
      yield* use("by-number", { from: 1 });
      const { cart } = yield* together({ ...costing(1200), recurring: true });
      const { bundles, total } = yield* quoted(cart);
      // By themselves they would be 900 and 600.
      assert.deepStrictEqual([total, bundles[0]?.off], [units(1200), units(300)]);
      const { id: customerId } = yield* World.addCustomer();
      const { invoice, order } = yield* World.order(customerId, cart);
      World.isWith(invoice, { total: 1200 });
      World.isWith((yield* servicesOf(order.id))[0], { firstAmount: 720, recurringAmount: 720 });
      World.isWith(yield* World.onlyDomain, { firstAmount: 480 });
      assert.deepStrictEqual(
        Array.map(yield* decisions, ({ decision: { _tag } }): string => _tag),
        ["Product", "Domain"],
      );
    }),
  );

  test.effect("costs the same sum when a part has become dearer, and all of that part belongs to it", () =>
    Effect.gen(function* () {
      yield* use("season");
      const { cart } = yield* together({ ...costing(1200), recurring: true });
      // By themselves they would be 1500 and 1200.
      World.isWith(yield* quoted(cart), { total: 1200 });
      const { id: customerId } = yield* World.addCustomer();
      const { invoice, order } = yield* World.order(customerId, cart);
      World.isWith(invoice, { total: 1200 });
      World.isWith((yield* servicesOf(order.id))[0], { firstAmount: 667, recurringAmount: 667 });
      World.isWith(yield* World.onlyDomain, { firstAmount: 533 });
    }),
  );

  test.effect("never costs more than its parts do by themselves", () =>
    Effect.gen(function* () {
      yield* use("by-number", { from: 1 });
      const { cart } = yield* together(costing(1999));
      const { bundles, total } = yield* quoted(cart);
      assert.deepStrictEqual([total, bundles[0]?.off], [units(1500), units(0)]);
    }),
  );

  test.effect("takes off each part what it says of the price that was decided, which counts again later", () =>
    Effect.gen(function* () {
      yield* use("by-number", { from: 1 });
      const { cart } = yield* together({ discounts: [percent(20), percent(100)] });
      const { id: customerId } = yield* World.addCustomer();
      const { invoice, order } = yield* World.order(customerId, cart);
      World.isWith(invoice, { total: 720 });
      World.isWith((yield* servicesOf(order.id))[0], { firstAmount: 720, recurringAmount: 900 });
      yield* World.pay(invoice, "first");
      yield* World.work;
      yield* World.liveThrough("2025-02-01");
      assert.deepStrictEqual(
        Array.map(yield* World.unpaid(customerId), ({ total }): number => total),
        [900],
      );
    }),
  );

  test.effect("leaves for the rules of the whole cart what it comes to, with the tax of each part", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true });
      yield* World.addTax(null, 20_000);
      const reduced = yield* operation(reduceTax(7000));
      yield* use("counter", { amount: 500 });
      const { cart } = yield* together(costing(1999), reduced);
      const { adjustments, bundles, total } = yield* quoted(cart);
      assert.deepStrictEqual(adjustments, [{ reason: "Taken off", amount: units(-500) }]);
      assert.strictEqual(bundles[0]?.off, units(201));
      // 1000 and 1200 become 909 and 1090, and 500 are 227 and 273 of these.
      const { id: customerId } = yield* World.addCustomer();
      const { invoice, order } = yield* World.order(customerId, cart);
      World.isWith(invoice, { subtotal: 1499, total });
      assert.strictEqual(total, 1499 + Math.round(682 * 0.07) + Math.round(817 * 0.2));
      const lines = yield* linesOf(invoice.id);
      assert.strictEqual(Number.sumAll(Array.map(lines, ([, amount]) => amount)), 1499);
      assert.deepStrictEqual(
        Array.filter(lines, ([kind]) => kind === "adjustment"),
        [
          ["adjustment", -227],
          ["adjustment", -273],
        ],
      );
      World.isWith((yield* servicesOf(order.id))[0], { firstAmount: 682, recurringAmount: 1000 });
      World.isWith(yield* World.onlyDomain, { firstAmount: 817 });
    }),
  );

  test.effect("is held by a quote at what was decided then", () =>
    Effect.gen(function* () {
      yield* use("by-number", { from: 1 });
      yield* use("counter", { amount: 100 });
      const { bundleId, cart } = yield* together(costing(1200));
      const { id: customerId } = yield* World.addCustomer();
      const { order } = yield* World.onAccount(
        customerId,
        HeldOrders.hold({ cart, notes: "", referrer: null, registrant: World.registrant }),
      );
      yield* use("by-number", { from: 1 }, false);
      yield* use("counter", { amount: 900 });
      yield* operation(Bundles.stop(bundleId, { isStopped: true }));
      const { invoice } = yield* World.onAccount(customerId, HeldOrders.place(order, {}));
      World.isWith(invoice, { total: 1100 });
      assert.deepStrictEqual(Array.map(yield* decisions, Struct.get("by")), ["by-number", "by-number", "counter"]);
    }),
  );

  test.effect("has each question asked once, and none for what the store lists", () =>
    Effect.gen(function* () {
      yield* use("listener");
      const heard = Ref.get(yield* Heard);
      const { cart, slug } = yield* together(costing(1200));
      assert.strictEqual((yield* inquiry(Store.bundle(slug, guest))).offer?.price, units(1200));
      assert.deepStrictEqual(yield* heard, []);
      World.isWith(yield* quoted(cart), { total: 1200 });
      assert.deepStrictEqual(Array.sort(yield* heard, Order.String), ["Cart", "Domain", "Product"]);
    }),
  );
});
