import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Result, Schema, Struct } from "effect";

import { Amount, sumAll, zero } from "#domain/Amount";
import { type BundleContent, BundleInput, type BundlePart, type BundleTrial } from "#domain/Bundles";
import { addDays } from "#domain/CalendarDate";
import type { Cart, CartDomain, CartProduct } from "#domain/Cart";
import { Agreed, type Discount } from "#domain/Discount";
import type { BundleId, CustomerId, ProductId } from "#domain/Ids";
import { PromotionCode } from "#domain/Promotions";
import { Rate } from "#domain/Rate";
import { CartQuote, StoreBundle } from "#domain/Store";
import { CurrencyCode, Extension, HostName, Slug } from "#domain/Text";
import * as BundleOffers from "#server/BundleOffers";
import * as Bundles from "#server/Bundles";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as HeldOrders from "#server/HeldOrders";
import { inquiry, operation } from "#server/Operation";
import * as OrderList from "#server/OrderList";
import * as Pricing from "#server/Pricing";
import * as Products from "#server/Products";
import * as Promotions from "#server/Promotions";
import * as Store from "#server/Store";

import * as World from "../support/world.ts";

const exact = { onExcessProperty: "error" } as const;
const guest = { customerId: null, language: "en" } as const;
const as = (customerId: CustomerId) => ({ customerId, language: "en" }) as const;
const start = Slug.make("start");
const com = Extension.make(".com");

const hosting = (productId: ProductId, values: Partial<typeof BundleContent.cases.Product.Type> = {}) => ({
  _tag: "Product" as const,
  productId,
  cycle: "monthly" as const,
  quantity: 1,
  choices: [],
  addons: [],
  ...values,
});
const domain = (values: Partial<typeof BundleContent.cases.Domain.Type> = {}) => ({
  _tag: "Domain" as const,
  extensions: [com],
  kinds: [],
  years: 1,
  extras: [],
  ...values,
});
const percent = (part: number): Discount => ({ _tag: "Percent", rate: Rate.make(part * 1000) });
const part = (content: BundleContent, discount: Discount | null = null): BundlePart => ({ content, discount });

const bundle = (parts: ReadonlyArray<BundlePart>, values: Partial<BundleInput> = {}): BundleInput => ({
  name: { en: "Good start" },
  slug: start,
  description: { en: "All that a website needs" },
  groupId: null,
  parts,
  sums: null,
  recurring: false,
  startsOn: null,
  endsOn: null,
  maxUses: null,
  ...values,
});
const add = (parts: ReadonlyArray<BundlePart>, values: Partial<BundleInput> = {}) =>
  operation(Bundles.add(bundle(parts, values)));
const sum = (amount: number) => ({ sums: { [World.usd]: Amount.make(amount) } });

/** A cart with the first part, a product, and the second one, a domain, of a bundle. */
const cartOf = (
  bundleId: BundleId,
  productId: ProductId,
  {
    item = {},
    name = "example.com",
    named = {},
    set = "a",
    ...cart
  }: {
    readonly item?: Partial<CartProduct>;
    readonly name?: string;
    readonly named?: Partial<CartDomain>;
    readonly set?: string;
  } & Partial<Cart> = {},
): Cart => ({
  products: [
    { ...World.cartProduct(productId), domain: HostName.make(name), bundled: { bundleId, set, part: 0 }, ...item },
  ],
  domains: [{ ...World.cartDomain(name), bundled: { bundleId, set, part: 1 }, ...named }],
  renewals: [],
  renewedServices: [],
  renewedNames: [],
  promotion: null,
  ...cart,
});
const fits = Schema.is(BundleInput);
const linesIn = ({ domains, products }: CartQuote) => [
  ...Array.flatMap(products, ({ lines }) => lines),
  ...Array.flatMap(domains, ({ lines }) => lines),
];
const quote = (cart: Cart, visitor: Parameters<typeof Store.quote>[1] = guest) =>
  Effect.tap(inquiry(Store.quote(cart, visitor)), (found) =>
    Schema.decodeEffect(Schema.toType(CartQuote), exact)(found),
  );
/** Whether the customer has to have the domain of each product already. */
const owned = (cart: Cart) => Effect.map(quote(cart), ({ products }) => Array.map(products, Struct.get("isOwnDomain")));
const refusal = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), (error) =>
    typeof error === "object" && error !== null && "rule" in error ? error.rule : error,
  );
const services = Database.use(({ read }) =>
  read.query.services.findMany({
    columns: { firstAmount: true, firstDiscount: true, recurringAmount: true },
    orderBy: { id: "asc" },
  }),
);
/** What a bundle would cost, with the code of each currency in place of all that is known of it. */
const tried = (trial: BundleTrial) =>
  Effect.map(
    inquiry(BundleOffers.tried(trial)),
    Array.map(({ currency, isFrom, parts }) => ({ currency: currency.code, isFrom, parts })),
  );

layer(World.layer, { buildPerTest: true })("Bundles", (test) => {
  test.effect("leave a product with a domain that its customer has to have already, if theirs is taken out", () =>
    Effect.gen(function* () {
      const under = HostName.make("tokyo1.example.net");
      const product = yield* World.addProduct({
        prices: { monthly: 1000 },
        values: { requireDomain: true, temporaryUnder: under },
      });
      const id = yield* add([part(hosting(product)), part(domain())], sum(1999));
      const cart = cartOf(id, product);
      assert.deepStrictEqual(yield* owned(cart), [false]);
      assert.deepStrictEqual(yield* owned({ ...cart, domains: [] }), [true]);
      const [item] = cart.products;
      assert.isDefined(item);
      const named = (name: string | null) =>
        owned({ ...cart, domains: [], products: [{ ...item, domain: name === null ? null : HostName.make(name) }] });
      assert.deepStrictEqual(yield* named("shop.tokyo1.example.net"), [false], "below the name of the operator");
      assert.deepStrictEqual(yield* named(null), [false]);
    }),
  );

  test.effect("cost one sum, which is divided over their parts to the last cent", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const backups = yield* World.addAddon(product, 333, 101);
      const id = yield* add(
        [part(hosting(product, { addons: [{ productId: backups, quantity: 1 }] })), part(domain())],
        {
          ...sum(1999),
          recurring: true,
        },
      );
      const cart = cartOf(id, product, { item: { addons: [{ productId: backups, quantity: 1 }] } });
      const quoted = yield* quote(cart, as(customer));
      assert.strictEqual(quoted.total, 1999);
      assert.deepStrictEqual(quoted.bundles, [
        { bundleId: id, set: "a", slug: start, name: "Good start", off: Amount.make(635), refusal: null },
      ]);
      const lines = linesIn(quoted);
      assert.deepStrictEqual(Array.map(lines, Struct.get("amount")), [1000, 333, 101, 1200]);
      assert.isTrue(Array.every(lines, ({ isBundled }) => isBundled));

      const { invoice, order } = yield* World.order(customer, cart);
      World.isWith(invoice, { total: 1999 });
      const billed = yield* World.invoiceNow(invoice.id);
      assert.include(Array.join(Array.map(billed.items, Struct.get("description")), "\n"), "Good start");
      const sold = yield* services;
      const one = yield* World.onlyDomain;
      // 1000 of 2634 cents cost 1000 × 1999 ÷ 2634 cents now, and as much with each renewal.
      assert.deepStrictEqual(Array.map(sold, Struct.get("recurringAmount")), [Agreed.make(759), Agreed.make(253)]);
      World.isWith(one, { firstAmount: Amount.make(911), recurringAmount: Amount.make(911) });
      assert.strictEqual(sumAll([...Array.map(sold, Struct.get("firstAmount")), one.firstAmount]), 1999);

      yield* World.pay(invoice, "first");
      yield* World.work;
      yield* World.liveThrough("2025-02-15");
      const [renewal] = yield* World.unpaid(customer);
      World.isWith(renewal, { total: 1012 });

      World.isWith(yield* inquiry(Bundles.view(id)), { uses: 1, standing: "running" });
      const found = yield* inquiry(OrderList.list({ bundleId: id }));
      assert.deepStrictEqual(Array.map(found.entries, Struct.get("id")), [order.id]);
    }),
  );

  test.effect("cost less by what each part says, and are renewed at their usual price unless they say otherwise", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000, annually: 10_000 } });
      const id = yield* add([
        part(hosting(product, { cycle: null }), percent(20)),
        part(domain(), { _tag: "Override", amounts: { [World.usd]: zero } }),
      ]);
      const cart = cartOf(id, product, { item: { cycle: "annually" } });
      const quoted = yield* quote(cart, as(customer));
      assert.strictEqual(quoted.total, 8000);
      const { invoice } = yield* World.order(customer, cart);
      World.isWith(invoice, { total: 8000 });
      World.isWith((yield* services)[0], { recurringAmount: Amount.make(10_000), firstDiscount: Amount.make(2000) });
      World.isWith(yield* World.onlyDomain, { firstAmount: zero, recurringAmount: Amount.make(1200) });
    }),
  );

  test.effect("take nothing off without all their parts, and whoever orders them so is told", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000, annually: 10_000 } });
      const other = yield* World.addProduct({ prices: { monthly: 1000 } });
      const id = yield* add([part(hosting(product), percent(50)), part(domain(), percent(50))]);
      const whole = cartOf(id, product);
      assert.strictEqual((yield* quote(whole)).total, 1100);
      const broken: ReadonlyArray<Cart> = [
        { ...whole, domains: [] },
        cartOf(id, product, { item: { cycle: "annually" } }),
        cartOf(id, product, { named: { years: 2 } }),
        cartOf(id, other),
        // Each part comes from one thing in the cart, and belongs to one set.
        cartOf(id, product, { named: { bundled: { bundleId: id, set: "b", part: 1 } } }),
        cartOf(id, product, { named: { bundled: { bundleId: id, set: "a", part: 0 } } }),
      ];
      yield* Effect.forEach(broken, (cart) =>
        Effect.gen(function* () {
          const quoted = yield* quote(cart);
          assert.isTrue(Array.every(quoted.bundles, ({ off }) => off === 0));
          assert.strictEqual(quoted.bundles[0]?.refusal?.rule, "bundle_incomplete");
          assert.strictEqual(yield* refusal(World.order(customer, cart)), "bundle_incomplete");
        }),
      );
    }),
  );

  test.effect("say nothing about what customers add to their parts", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const backups = yield* World.addAddon(product, 300, 0);
      const id = yield* add([part(hosting(product)), part(domain())], sum(1500));
      const plain = yield* quote(cartOf(id, product));
      const more = yield* quote(cartOf(id, product, { item: { addons: [{ productId: backups, quantity: 1 }] } }));
      assert.deepStrictEqual([plain.total, more.total], [1500, 1800]);
      assert.deepStrictEqual(
        Array.map(linesIn(more), ({ amount, isBundled }) => [amount, isBundled]),
        [
          [1000, true],
          [300, false],
          [1200, true],
        ],
      );
    }),
  );

  test.effect("are not sold more often than they may be, however many order at once", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const id = yield* add([part(hosting(product), percent(10)), part(domain())], { maxUses: 2 });
      const [one, two] = [cartOf(id, product, { name: "one.com" }), cartOf(id, product, { name: "two.com", set: "b" })];
      const three = cartOf(id, product, { name: "three.com", set: "c" });
      const together = {
        ...one,
        products: [...one.products, ...two.products, ...three.products],
        domains: [...one.domains, ...two.domains, ...three.domains],
      };
      const { id: customer } = yield* World.addCustomer();
      assert.strictEqual(yield* refusal(World.order(customer, together)), "bundle_not_offered");
      const buyers = yield* Effect.forEach(["one.com", "two.com", "three.com", "four.com"], (name) =>
        Effect.map(World.addCustomer(name), (buyer) => ({ buyer: buyer.id, name })),
      );
      const placed = yield* Effect.forEach(
        buyers,
        ({ buyer, name }) => Effect.result(World.order(buyer, cartOf(id, product, { name }))),
        { concurrency: 4 },
      );
      assert.strictEqual(Array.length(Array.filter(placed, Result.isSuccess)), 2);
      World.isWith(yield* inquiry(Bundles.view(id)), { uses: 2, standing: "used_up" });
    }),
  );

  test.effect("are offered on their days, until staff stop them, and in the currencies that they have a price in", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const parts = [part(hosting(product)), part(domain())];
      const id = yield* add(parts, {
        ...sum(1500),
        startsOn: addDays(World.begin, 1),
        endsOn: addDays(World.begin, 2),
      });
      const cart = cartOf(id, product);
      const refused = refusal(World.order(customer, cart));
      assert.strictEqual(yield* refused, "bundle_not_offered");
      World.isWith((yield* quote(cart)).bundles[0], { off: zero });
      assert.isNull((yield* inquiry(Store.bundle(start, guest))).offer);
      yield* World.setDay("2025-01-16");
      assert.isNotNull((yield* inquiry(Store.bundle(start, guest))).offer);
      yield* operation(Bundles.stop(id, { isStopped: true }));
      assert.strictEqual(yield* refused, "bundle_not_offered");
      yield* operation(Bundles.stop(id, { isStopped: false }));
      yield* operation(Bundles.edit(id, bundle(parts, { sums: { [CurrencyCode.make("JPY")]: Amount.make(1500) } })));
      assert.strictEqual(yield* refused, "bundle_not_offered");
    }),
  );

  test.effect("have their own price, which no promotion lowers further", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const id = yield* add([part(hosting(product)), part(domain())], sum(1500));
      const code = PromotionCode.make("TENTH");
      yield* operation(
        Promotions.add({
          code,
          discount: percent(10),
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
      const cart = cartOf(id, product, { promotion: code });
      const alone = yield* quote(cart);
      World.isWith(alone, { total: 1500 });
      assert.strictEqual(alone.promotion?.refusal?.rule, "promotion_in_bundle");
      assert.strictEqual(yield* refusal(World.order(customer, cart)), "promotion_in_bundle");
      // What is in the cart besides costs less as ever.
      const more = { ...cart, products: [...cart.products, World.cartProduct(product)] };
      const quoted = yield* quote(more);
      World.isWith(quoted, { total: 2400 });
      World.isWith(quoted.promotion ?? undefined, { off: Amount.make(100), refusal: null });
      World.isWith((yield* World.order(customer, more)).invoice, { total: 2400 });
    }),
  );

  test.effect("keep the price that a quote holds, although they have ended since", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const id = yield* add([part(hosting(product)), part(domain())], { ...sum(1500), recurring: true });
      const { lines, order } = yield* World.onAccount(
        customer,
        HeldOrders.hold({ cart: cartOf(id, product), notes: "", referrer: null, registrant: World.registrant }),
      );
      assert.strictEqual(sumAll(Array.map(lines, Struct.get("unitPrice"))), 1500);
      yield* operation(Bundles.stop(id, { isStopped: true }));
      const { invoice } = yield* World.onAccount(customer, HeldOrders.place(order, {}));
      World.isWith(invoice, { total: 1500 });
      World.isWith((yield* services)[0], { recurringAmount: Amount.make(682) });
      World.isWith(yield* inquiry(Bundles.view(id)), { uses: 1 });
    }),
  );

  test.effect("stand in their section with what they cost, and lead to what is left to choose", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({
        prices: { monthly: 1000, annually: 10_000 },
        values: { requireDomain: true },
      });
      const backups = yield* World.addAddon(product, 300, 0);
      const group = yield* Database.use(({ read }) => read.query.productGroups.findFirst());
      assert.isDefined(group);
      const parts = [
        part(hosting(product, { cycle: null, addons: [{ productId: backups, quantity: 1 }] }), percent(10)),
        part(domain()),
      ];
      const id = yield* add(parts, { groupId: group.id });
      yield* add(parts, { slug: Slug.make("secret") });
      const section = yield* inquiry(Store.section(group.slug, guest));
      assert.deepStrictEqual(Array.map(section.group.bundles, Struct.omit(["description", "name"])), [
        {
          id,
          slug: start,
          usual: Amount.make(2500),
          price: Amount.make(2370),
          isFrom: true,
          contents: [{ text: "Plan 1", language: "en" }, null],
        },
      ]);
      const found = yield* inquiry(Store.bundle(start, guest));
      yield* Schema.decodeEffect(Schema.toType(StoreBundle), exact)(found);
      const [first, second] = found.parts;
      assert(first?._tag === "Product" && second?._tag === "Domain");
      World.isWith(first, { takesDomain: true, includes: ["Backups"] });
      assert.deepStrictEqual(Array.map(first.product.offers, Struct.get("cycle")), ["monthly", "annually"]);
      assert.deepStrictEqual(first.product.addons, []);
      assert.isNotNull((yield* inquiry(Store.bundle(Slug.make("secret"), guest))).offer);
    }),
  );

  test.effect("are made of what is sold, which is not deleted as long as it is in one", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const other = yield* World.addProduct({ prices: { monthly: 1000 } });
      const backups = yield* World.addAddon(other, 300, 0);
      const refused = (content: BundleContent) => refusal(add([part(content), part(domain())]));
      assert.strictEqual(yield* refused(hosting(product, { cycle: "onetime" })), "cycle_not_offered");
      assert.strictEqual(yield* refused(hosting(product, { quantity: 2 })), "quantity_not_offered");
      assert.strictEqual(
        yield* refused(hosting(product, { addons: [{ productId: backups, quantity: 1 }] })),
        "addon_not_offered",
      );
      const parts = [part(hosting(product), percent(10)), part(domain())];
      const id = yield* add(parts);
      assert.strictEqual(yield* refusal(add(parts)), "bundles_slug_taken");
      assert.strictEqual(yield* refusal(operation(Products.remove(product))), "in_use");
      World.isWith(yield* inquiry(Products.outlook(product)), { bundles: 1 });
      World.isWith(yield* inquiry(Products.outlook(other)), { bundles: 0 });

      yield* World.order(customer, cartOf(id, product));
      assert.strictEqual(yield* refusal(operation(Bundles.remove(id))), "in_use");
      const unsold = yield* add(parts, { slug: Slug.make("other"), name: { en: "Zweites", de: "Köln" } });
      const { entries } = yield* inquiry(Bundles.list({ search: "koln" }));
      assert.deepStrictEqual(Array.map(entries, Struct.pick(["id", "parts", "uses"])), [
        { id: unsold, parts: [{ en: "Plan 1" }, null], uses: 0 },
      ]);
      yield* operation(Bundles.remove(unsold));
      yield* operation(Products.remove(other));
    }),
  );

  test.effect("say a price only where nothing is left open that changes it", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const amount: Discount = { _tag: "Fixed", amounts: { [World.usd]: Amount.make(100) } };
      assert.isTrue(fits(bundle([part(hosting(product), amount), part(domain())])));
      assert.isFalse(fits(bundle([part(hosting(product, { cycle: null }), amount), part(domain())])));
      assert.isFalse(fits(bundle([part(hosting(product)), part(domain({ years: null }))], sum(1500))));
      assert.isFalse(fits(bundle([part(hosting(product), percent(10)), part(domain())], sum(1500))));
      assert.isFalse(fits(bundle([part(domain())])));
    }),
  );

  test.effect("show what they would cost, and what there is to choose, before anybody saves them", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000, annually: 10_000 } });
      const backups = yield* World.addAddon(product, 300, 50);
      const usual = [Amount.make(1000), Amount.make(1200)] as const;
      const fixed = [part(hosting(product)), part(domain())];
      assert.deepStrictEqual(yield* tried({ parts: fixed, ...sum(1100) }), [
        {
          currency: World.usd,
          isFrom: false,
          parts: [
            { usual: usual[0], price: Amount.make(500) },
            { usual: usual[1], price: Amount.make(600) },
          ],
        },
      ]);
      const open = [part(hosting(product, { cycle: null }), percent(20)), part(domain())];
      assert.deepStrictEqual(yield* tried({ parts: open, sums: null }), [
        {
          currency: World.usd,
          isFrom: true,
          parts: [
            { usual: usual[0], price: Amount.make(800) },
            { usual: usual[1], price: usual[1] },
          ],
        },
      ]);
      // Without an amount in any currency it is sold in none.
      assert.deepStrictEqual(yield* tried({ parts: fixed, sums: {} }), []);

      const monthly = yield* inquiry(Bundles.choosable(product, "monthly"));
      assert.deepStrictEqual(Array.map(monthly.addons, Struct.get("id")), [backups]);
      // Whoever leaves the cycle open sees the prices of the shortest one.
      assert.deepStrictEqual(yield* inquiry(Bundles.choosable(product, undefined)), monthly);
    }),
  );

  test.effect("take off once what they say, and never once for each service of a part", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const backups = yield* World.addAddon(product, 300, 0, "monthly", { quantities: "scaling" });
      const three = [{ productId: backups, quantity: 3 }];
      const amount: Discount = { _tag: "Fixed", amounts: { [World.usd]: Amount.make(500) } };
      const parts = [part(hosting(product, { addons: three }), amount), part(domain())];
      const id = yield* add(parts);
      const cart = cartOf(id, product, { item: { addons: three } });
      const usual = 1000 + 3 * 300 + 1200;
      assert.strictEqual((yield* quote(cart)).total, usual - 500);
      // From now on three of them are three services.
      const { products } = tables;
      yield* operation(
        Writer.use((writer) => writer.update(products).set({ quantities: "several" }).where(eq(products.id, backups))),
      );
      const quoted = yield* quote(cart);
      World.isWith(quoted, { total: usual });
      assert.strictEqual(quoted.bundles[0]?.refusal?.rule, "bundle_incomplete");
      assert.strictEqual(yield* refusal(add(parts, { slug: Slug.make("other") })), "quantity_not_offered");
    }),
  );

  test.effect("tell what orders with them brought in", () =>
    Effect.gen(function* () {
      const { id: customer } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const id = yield* add([part(hosting(product)), part(domain())], sum(1500));
      const { invoice } = yield* World.order(customer, cartOf(id, product));
      yield* World.order(customer, { products: [World.cartProduct(product)] });
      const use = inquiry(Bundles.use(id));
      World.isWith(yield* use, { income: World.dollars(0), off: World.dollars(700) });
      yield* World.pay(invoice, "paid");
      const found = yield* use;
      World.isWith(found, { income: World.dollars(1500) });
      assert.strictEqual(found.sold.length, 2);
    }),
  );
});
