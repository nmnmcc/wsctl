import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Duration, Effect, flow, HashMap, Option, Ref, Schema, Stream, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import { Amount, negate, sumAll, zero } from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Cart } from "#domain/Cart";
import type { Cycle } from "#domain/Cycle";
import { due } from "#domain/Discount";
import { WantedDomain } from "#domain/DomainIdeas";
import type { CustomerId, ProductId } from "#domain/Ids";
import type { RegistrarName } from "#domain/Modules";
import { PromotionCode, type PromotionInput } from "#domain/Promotions";
import { Rate } from "#domain/Rate";
import {
  CartQuote,
  FoundDomains,
  type FoundSoFar,
  joined,
  type Narrowing,
  type ProductOffer,
  Storefront,
  StoreProduct,
} from "#domain/Store";
import { taxesOf } from "#domain/Tax";
import { CountryCode, CurrencyCode, Extension, HostName, Slug } from "#domain/Text";
import type { ProductStatus } from "#domain/Vocabulary";
import * as Currencies from "#server/Currencies";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Extensions from "#server/Extensions";
import * as Ledger from "#server/Ledger";
import { Registries } from "#server/modules/Registries";
import { inquiry, operation } from "#server/Operation";
import * as Options from "#server/Options";
import * as Pricing from "#server/Pricing";
import * as ProductGroups from "#server/ProductGroups";
import * as Promotions from "#server/Promotions";
import * as PromotionSales from "#server/PromotionSales";
import type * as Shoppers from "#server/Shoppers";
import * as Store from "#server/Store";
import { Tallies } from "#server/Tallies";

import * as Desk from "../support/desk.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

/** Refuses what has more in it than its schema tells. */
const exact = { onExcessProperty: "error" } as const;

const guest: Shoppers.Visitor = { customerId: null, language: "en" };
const as = (customerId: CustomerId): Shoppers.Visitor => ({ customerId, language: "en" });
const jpy = CurrencyCode.make("JPY");

const slugsOf = ({ groups }: Storefront) =>
  Array.map(Array.flatMap(groups, Struct.get("products")), Struct.get("slug"));

const monthly = (price: number) => ({
  currency: World.usd,
  cycle: "monthly" as const,
  price: Amount.make(price),
  setupFee: zero,
});

const offer = (cycle: Cycle, price: number, before: number | null = null): ProductOffer => ({
  cycle,
  price: Amount.make(price),
  setupFee: zero,
  before: before === null ? null : Amount.make(before),
});

/** When the first product ends that somebody orders today. */
const termFor = (visitor: Shoppers.Visitor) =>
  Effect.map(inquiry(Store.product(Slug.make("plan-1"), visitor)), Struct.get("term"));

/** Puts a customer into a group that pays a fifth less. */
const addReseller = Effect.gen(function* () {
  const { id: groupId } = yield* World.addGroup("Resellers", { discount: Rate.make(20_000) });
  return yield* World.addCustomer("Ada", { groupId });
});

const search = (text: string, visitor = guest) =>
  Effect.gen(function* () {
    const found = yield* Store.findDomains({ wanted: World.wish(text) }, visitor);
    yield* Schema.decodeEffect(Schema.toType(FoundDomains), exact)(found);
    return Array.map(found.domains, ({ name, state }) => [name, state]);
  });

const promotion: PromotionInput = {
  code: PromotionCode.make("TENTH"),
  discount: { _tag: "Percent", rate: Rate.make(10_000) },
  recurring: true,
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
};

const addPromotion = (code: string, values: Partial<PromotionInput>) =>
  operation(Promotions.add({ ...promotion, code: PromotionCode.make(code), ...values }));

/** Why an order of a product cannot have a promotion. */
const reasonOf = (code: string, product: ProductId) =>
  Effect.map(
    quote({ products: [World.cartProduct(product)], promotion: PromotionCode.make(code) }),
    Struct.get("promotion"),
  ).pipe(Effect.map((applied) => applied?.refusal?.rule));

layer(World.layer, { buildPerTest: true })("The store", (test) => {
  test.effect("shows what is for sale in the chosen currency, and nothing that is hidden", () =>
    Effect.gen(function* () {
      yield* World.addProduct({ prices: { annually: 10_000, monthly: 1000 }, values: { stock: 0 } });
      yield* World.addProduct({ prices: { monthly: 1000 }, values: { status: "unlisted" } });
      yield* World.addProduct({ prices: { monthly: 1000 }, values: { status: "retired" } });
      yield* World.addProduct({ prices: {}, values: { payType: "free" } });
      yield* World.addProduct({ prices: { onetime: 500 }, values: { payType: "onetime" } });

      const front = yield* inquiry(Store.front(guest));
      yield* Schema.decodeEffect(Schema.toType(Storefront), exact)(front);
      assert.deepStrictEqual(slugsOf(front), ["plan-1", "plan-4", "plan-5"]);
      const [plan] = Array.flatMap(front.groups, Struct.get("products"));
      World.isWith(plan, { isSoldOut: true });
      assert.deepStrictEqual(plan?.offers, [offer("monthly", 1000), offer("annually", 10_000)]);

      const inYen = yield* inquiry(Store.front({ ...guest, currency: jpy }));
      assert.deepStrictEqual(inYen.currency, { code: jpy, decimals: 0 });
      assert.deepStrictEqual(slugsOf(inYen), ["plan-4"], "only what is free has no price in yen");
      const gone = yield* inquiry(Store.front({ ...guest, currency: CurrencyCode.make("XTS") }));
      assert.strictEqual(gone.currency.code, World.usd, "a currency that is not on offer is the default one");
    }),
  );

  test.effect("compares what is for sale, and tells nothing of the rest", () =>
    Effect.gen(function* () {
      const group = {
        name: { en: "Websites" },
        slug: Slug.make("websites"),
        headline: {},
        hidden: false,
        traits: [],
      };
      const groupId = yield* operation(ProductGroups.add(group));
      const add = (status: ProductStatus) =>
        World.addProduct({ prices: { monthly: 1000 }, values: { status, groupId } });
      const small = yield* add("listed");
      const large = yield* add("listed");
      const secret = yield* add("unlisted");
      yield* operation(
        ProductGroups.edit(groupId, {
          ...group,
          traits: [
            World.trait("Certificate", { [small]: {}, [large]: {}, [secret]: {} }),
            World.trait("Storage", { [small]: { en: "10 GB", fr: "10 Go" } }),
            World.trait("Root access", { [secret]: {} }),
          ],
        }),
      );
      const { traits } = yield* inquiry(ProductGroups.view(groupId));
      const [certificate, storage] = Array.map(traits, Struct.get("id"));
      assert(certificate !== undefined && storage !== undefined);
      const { groups } = yield* inquiry(Store.front({ ...guest, language: "fr" }));
      const [section] = groups;
      assert.deepStrictEqual(
        Array.map(section?.traits ?? [], ({ name }) => name.text),
        ["Storage", "Certificate"],
      );
      assert.deepStrictEqual(section?.products[0]?.traits, {
        [certificate]: null,
        [storage]: { text: "10 Go", language: "fr" },
      });
      const { traits: own } = yield* inquiry(Store.product(Slug.make("plan-1"), guest));
      assert.deepStrictEqual(own, [
        { name: { text: "Certificate", language: "en" }, value: null },
        { name: { text: "Storage", language: "en" }, value: { text: "10 GB", language: "en" } },
      ]);
    }),
  );

  test.effect("shows customers the prices of their group in the currency of their account", () =>
    Effect.gen(function* () {
      yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* addReseller;
      const { currency, groups } = yield* inquiry(Store.front({ ...as(id), currency: jpy }));
      assert.strictEqual(currency.code, World.usd);
      assert.deepStrictEqual(groups[0]?.products[0]?.offers, [offer("monthly", 800)]);
    }),
  );

  test.effect("lists prices with the taxes of the place that somebody looks from, or without them", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true, taxDomains: true });
      yield* World.addTax("FR", 20_000, { en: "VAT", fr: "TVA" });
      yield* World.addProduct({ prices: { monthly: 1000 } });
      const listed = Effect.fnUntraced(function* (look: Partial<Shoppers.Visitor>) {
        const { groups, taxes } = yield* inquiry(Store.front({ ...guest, ...look }));
        const [offered] = groups[0]?.products[0]?.offers ?? [];
        const extensions = yield* inquiry(Store.extensions({ ...guest, ...look }));
        assert.deepStrictEqual(extensions.taxes, taxes);
        return [offered?.price, extensions.extensions[0]?.prices[0]?.register, taxes.areIncluded, taxes.kinds];
      });
      const country = CountryCode.make("FR");
      const levels = [[{ name: "VAT", rate: 20_000 }]];
      assert.deepStrictEqual<unknown>(yield* listed({}), [1000, 1200, false, [[]]]);
      assert.deepStrictEqual<unknown>(yield* listed({ country }), [1000, 1200, false, levels]);
      assert.deepStrictEqual<unknown>(yield* listed({ country, prices: "with_taxes" }), [1200, 1440, true, levels]);
      assert.strictEqual((yield* inquiry(Store.front({ ...guest, country }))).taxes.country, country);

      yield* World.setRules({ taxes: true, taxDomains: false });
      const { extensions, taxes } = yield* inquiry(Store.extensions({ ...guest, country, prices: "with_taxes" }));
      assert.deepStrictEqual<unknown>([extensions[0]?.prices[0]?.register, taxes.kinds], [1200, []]);
      yield* World.setRules({ taxes: true, taxDomains: true, taxInclusive: true });
      assert.deepStrictEqual<unknown>(yield* listed({ country, prices: "without_taxes" }), [833, 1000, false, levels]);
    }),
  );

  test.effect("shows a visitor the currency of the place that they look from, unless they have chosen another", () =>
    Effect.gen(function* () {
      const [euro, usual] = [CurrencyCode.make("EUR"), CurrencyCode.make("USD")];
      yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 0.9 }));
      const shown = Effect.fnUntraced(function* (look: Partial<Shoppers.Visitor>) {
        return (yield* inquiry(Store.front({ ...guest, ...look }))).currency.code;
      });
      const [france, poland] = [CountryCode.make("FR"), CountryCode.make("PL")];
      assert.strictEqual(yield* shown({}), usual);
      assert.strictEqual(yield* shown({ country: france }), euro);
      assert.strictEqual(yield* shown({ country: france, currency: usual }), usual);
      assert.strictEqual(yield* shown({ country: poland }), usual, "yen are not on offer");
      // As long as somebody has not said where they are, they are taken to be where the company is.
      yield* World.setRules({ companyAddress: addressIn("DE") });
      assert.strictEqual(yield* shown({}), euro);
      assert.strictEqual(yield* shown({ country: poland }), usual);
    }),
  );

  test.effect("says of a tax of nothing why it is none, and names the place where there is none", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true });
      yield* World.addTax("FR", 0, { en: "Small business, no VAT" });
      yield* World.addProduct({ prices: { monthly: 1000 } });
      const taxesIn = Effect.fnUntraced(function* (country: string) {
        const { taxes } = yield* inquiry(Store.front({ ...guest, country: CountryCode.make(country) }));
        return taxes;
      });
      assert.deepStrictEqual<unknown>(yield* taxesIn("FR"), {
        areIncluded: false,
        kinds: [[{ name: "Small business, no VAT", rate: 0 }]],
        country: "FR",
        followAddress: false,
      });
      assert.deepStrictEqual<unknown>(yield* taxesIn("US"), {
        areIncluded: false,
        kinds: [[]],
        country: "US",
        followAddress: false,
      });
    }),
  );

  test.effect("lists what can be had beside its products once, with all of them that it is for", () =>
    Effect.gen(function* () {
      const small = yield* World.addProduct({ prices: { monthly: 1000 } });
      const large = yield* World.addProduct({ prices: { monthly: 2000 } });
      yield* World.addAddon(small, 300, 0);
      const option = { hidden: false, moduleKey: "" };
      const value = { id: null, moduleValue: "", hidden: false };
      yield* operation(
        Options.add({
          name: { en: "Extras" },
          description: {},
          products: [small, large],
          options: [
            {
              ...option,
              id: null,
              kind: "select",
              name: { en: "System" },
              values: [
                { ...value, name: { en: "Linux" }, prices: [] },
                { ...value, name: { en: "Windows" }, prices: [monthly(1500)] },
              ],
            },
            {
              ...option,
              id: null,
              kind: "quantity",
              name: { en: "Storage" },
              unit: { en: "GB" },
              minimum: 0,
              maximum: 100,
              step: 10,
              onlyMore: false,
              prices: [monthly(20)],
            },
          ],
        }),
      );
      const { extras } = yield* inquiry(Store.front(guest));
      assert.deepStrictEqual<unknown>(
        Array.map(extras, ({ name, offers, products, value: chosen }) => [
          name.text,
          chosen?.text,
          products,
          offers[0].price,
        ]),
        [
          ["Backups", undefined, [small], 300],
          ["System", "Windows", [small, large], 1500],
          ["Storage", "10 GB", [small, large], 200],
        ],
      );
    }),
  );

  test.effect("has prices for the domains of a group, and those for everyone where it has none", () =>
    Effect.gen(function* () {
      const { groupId, id } = yield* addReseller;
      const price = { currency: World.usd, years: 1, register: Amount.make(1000), transfer: null, renew: null };
      yield* operation(
        Extensions.add({
          extension: Extension.make(".net"),
          ...World.anExtension(),
          prices: [
            { ...price, groupId, years: 2, renew: Amount.make(1500) },
            { ...price, groupId: null, transfer: Amount.make(900), renew: Amount.make(1100) },
            { ...price, groupId, register: Amount.make(500) },
          ],
        }),
      );
      const pricesOf = Effect.fnUntraced(function* (visitor: Shoppers.Visitor) {
        const { extensions } = yield* inquiry(Store.extensions(visitor));
        return Array.flatMap(extensions, ({ extension, prices }) => (extension === ".net" ? prices : []));
      });
      assert.deepStrictEqual<unknown>(yield* pricesOf(guest), [
        { years: 1, register: 1000, transfer: 900, renew: 1100 },
      ]);
      assert.deepStrictEqual<unknown>(yield* pricesOf(as(id)), [
        { years: 1, register: 400, transfer: 720, renew: 880 },
        { years: 2, register: 800, transfer: null, renew: 1200 },
      ]);
      yield* World.order(id, { domains: [World.cartDomain("ada.net")] });
      World.isWith(yield* World.onlyDomain, { firstAmount: 400, recurringAmount: 1100 });
    }),
  );

  test.effect("shows each text in the language of the reader, or says in which other one it is", () =>
    Effect.gen(function* () {
      const name = { en: "Large", de: "Groß" };
      yield* World.addProduct({ prices: { monthly: 1000 }, values: { name } });
      const slug = Slug.make("plan-1");
      const inGerman = yield* inquiry(Store.product(slug, { ...guest, language: "de" }));
      assert.deepStrictEqual(inGerman.name, { text: "Groß", language: "de" });
      const inFrench = yield* inquiry(Store.product(slug, { ...guest, language: "fr" }));
      assert.deepStrictEqual(inFrench.name, { text: "Large", language: "en" });
      assert.deepStrictEqual(inFrench.description, { text: "", language: "fr" });
    }),
  );

  test.effect(
    "offers to register and to transfer a domain with a product only as long as it sells domains for that",
    () =>
      Effect.gen(function* () {
        const product = yield* World.addProduct({ prices: { monthly: 1000 }, values: { requireDomain: true } });
        const slug = Slug.make("plan-1");
        const sources = Effect.map(inquiry(Store.product(slug, guest)), Struct.get("sources"));
        assert.deepStrictEqual(yield* sources, ["register", "transfer", "own"]);
        const changed = (values: Partial<typeof tables.products.$inferInsert>) =>
          operation(
            Writer.use((writer) => writer.update(tables.products).set(values).where(eq(tables.products.id, product))),
          );
        // A host name is written and not come by.
        yield* changed({ kind: "server" });
        assert.deepStrictEqual(yield* sources, []);
        yield* changed({ kind: "hosting" });

        yield* operation(Writer.use((writer) => writer.update(tables.tldPrices).set({ transfer: null })));
        assert.deepStrictEqual(yield* sources, ["register", "own"]);
        yield* operation(Extensions.remove(Extension.make(".com")));
        assert.deepStrictEqual(yield* sources, ["own"]);
        yield* changed({ temporaryUnder: HostName.make("tokyo1.example.net") });
        assert.deepStrictEqual(yield* sources, ["own", "temporary"]);
        yield* changed({ requireDomain: false });
        assert.deepStrictEqual(yield* sources, ["temporary"]);
        yield* changed({ kind: "server" });
        assert.deepStrictEqual(yield* sources, []);
      }),
  );

  test.effect("says when something ends that is ordered today, unless staff look at it before", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({
        prices: {},
        setup: "accept",
        values: { termDays: 14, payType: "free" },
      });
      const { id } = yield* World.addCustomer();
      const term = { endsOn: "2025-01-29", remindedOn: "2025-01-26" };
      World.isWith((yield* termFor(guest)) ?? undefined, term);
      yield* World.setRules({ checkNewCustomers: true });
      assert.isNull(yield* termFor(guest));
      World.isWith((yield* termFor(as(id))) ?? undefined, term);
      yield* World.setRules({ remindLastDay: null });
      World.isWith((yield* termFor(guest)) ?? undefined, { ...term, remindedOn: null });
      yield* World.setRules({ acceptPaidOrders: false });
      assert.isNull(yield* termFor(guest));
      yield* World.setRules({ acceptPaidOrders: true });
      yield* operation(Writer.use((writer) => writer.update(tables.products).set({ module: null })));
      assert.isNull(yield* termFor(guest), "staff set it up, on whatever day that is");
      // Whoever orders it reads that beside it.
      const [ordered] = (yield* inquiry(
        Store.quote(
          {
            products: [{ ...World.cartProduct(product), cycle: "free" }],
            domains: [],
            renewals: [],
            renewedServices: [],
            renewedNames: [],
            promotion: null,
          },
          { ...guest, currency: World.usd },
        ),
      )).products;
      assert.deepStrictEqual(Array.flatMap(ordered?.lines ?? [], Struct.get("details")), [
        "example.com",
        "15–29\u00a0Jan\u00a02025",
      ]);
    }),
  );

  test.effect("shows a hidden product to who knows its address, with what can still be chosen", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 }, values: { status: "unlisted" } });
      yield* World.addAddon(product, 300, 0);
      const option = { name: { en: "Color" }, moduleKey: "", hidden: false, kind: "select" } as const;
      const value = { id: null, moduleValue: "", hidden: false };
      const red = { ...value, name: { en: "Red" }, prices: [monthly(100)] };
      const blue = { ...value, name: { en: "Blue" }, prices: [] };
      const green = { ...value, name: { en: "Green" }, hidden: true, prices: [] };
      yield* operation(
        Options.add({
          name: { en: "Extras" },
          description: {},
          products: [product],
          options: [
            { ...option, id: null, values: [red, blue, green] },
            { ...option, id: null, hidden: true, values: [red] },
          ],
        }),
      );
      const shown = yield* inquiry(Store.product(Slug.make("plan-1"), guest));
      yield* Schema.decodeEffect(Schema.toType(StoreProduct), exact)(shown);
      assert.deepStrictEqual(
        Array.map(shown.options, ({ values }) => Array.map(values, ({ name, offers }) => [name.text, offers[0].price])),
        [
          [
            ["Red", 100],
            ["Blue", 0],
          ],
        ],
      );
      const { before, ...own } = offer("monthly", 300);
      assert.isNull(before);
      assert.deepStrictEqual(shown.addons[0]?.offers, [{ with: "monthly", ...own }]);

      yield* operation(Writer.use((writer) => writer.update(tables.products).set({ status: "retired" })));
      assert.strictEqual((yield* Effect.flip(inquiry(Store.product(Slug.make("plan-1"), guest))))._tag, "NotFound");
    }),
  );
});

const quote = (cart: Partial<Cart>, visitor = guest, isUndecided = false) =>
  inquiry(
    Store.quote(
      { products: [], domains: [], renewals: [], renewedServices: [], renewedNames: [], promotion: null, ...cart },
      { ...visitor, isUndecided },
    ),
  );

layer(World.layer, { buildPerTest: true })("A quote for a cart", (test) => {
  test.effect("says what the credit of the account pays at once, to whoever may know of it", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const cart = { products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))] };
      const grant = (cents: number) =>
        World.onAccount(id, Ledger.grant(Amount.make(cents), { _tag: "Adjusted", note: "Thank you" }));
      const owner = { ...as(id), seesCredit: true };
      World.isWith(yield* quote(cart, owner), { total: 1000, credit: 0 });
      yield* grant(250);
      World.isWith(yield* quote(cart, owner), { total: 1000, credit: 250 });
      World.isWith(yield* quote(cart, as(id)), { total: 1000, credit: 0 });
      yield* grant(5000);
      const covered = yield* quote(cart, owner);
      World.isWith(covered, { total: 1000, credit: 1000 });
      // Nothing is left for which somebody would choose a way to pay.
      assert.isEmpty(covered.ways);
      const { invoice } = yield* World.order(id, cart);
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "paid", credit: 1000 });

      yield* World.setRules({ applyCredit: false });
      World.isWith(yield* quote(cart, owner), { total: 1000, credit: 0 });
    }),
  );

  test.effect("is what the order bills, line for line", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true, taxDomains: true });
      yield* World.addTax(null, 19_000);
      const { id } = yield* addReseller;
      const product = yield* World.addProduct({ prices: { monthly: 1099 }, values: { billingDay: 1 } });
      const addon = yield* World.addAddon(product, 333, 100);
      const code = PromotionCode.make("TENTH");
      yield* operation(Promotions.add({ ...promotion, code }));
      const cart: Cart = {
        products: [
          {
            ...World.cartProduct(product),
            addons: [{ productId: addon, quantity: 1 }],
            domain: HostName.make("ada.com"),
          },
        ],
        domains: [World.cartDomain("ada.com")],
        renewals: [],
        renewedServices: [],
        renewedNames: [],
        promotion: code,
      };
      const quoted = yield* inquiry(Store.quote(cart, as(id)));
      yield* Schema.decodeEffect(Schema.toType(CartQuote), exact)(quoted);
      const { invoice, order } = yield* World.order(id, cart);
      const billed = yield* World.invoiceNow(invoice.id);

      const listed = Array.flatMap([...quoted.products, ...quoted.domains], ({ lines }) =>
        Array.map(lines, ({ amount }) => amount),
      );
      const amounts = Array.map(billed.items, Struct.get("amount"));
      assert.strictEqual(amounts.length, 5);
      assert(quoted.promotion !== null);
      assert.sameMembers([...listed, negate(quoted.promotion.off)], amounts);
      assert.deepStrictEqual(
        { subtotal: quoted.subtotal, total: quoted.total, tax: quoted.taxes[0]?.amount },
        { subtotal: billed.subtotal, total: billed.total, tax: taxesOf(billed) },
      );
      assert.strictEqual(order.total, quoted.total);
      const [service, extra] = yield* operation(
        Writer.use((writer) => writer.select().from(tables.services).orderBy(tables.services.createdAt)),
      );
      assert(service !== undefined && extra !== undefined);
      const terms = { discount: Rate.make(20_000), relief: null };
      const net = Array.map([service, extra], ({ recurringAmount }) =>
        due(recurringAmount, terms, { taxable: true, taxClassId: null }),
      );
      const [first, yearly] = quoted.later;
      World.isWith(first, {
        months: 1,
        amount: Amount.make(Math.round(sumAll(net) * 1.19)),
        from: "2025-02-01",
      });
      assert.strictEqual(yearly?.months, 12);
    }),
  );

  test.effect("tells what is paid in the first year, which is what its invoices come to", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true, taxDomains: true });
      yield* World.addTax(null, 19_000);
      const { id } = yield* addReseller;
      const product = yield* World.addProduct({ prices: { monthly: 1099 } });
      const addon = yield* World.addAddon(product, 333, 100);
      const code = PromotionCode.make("TENTH");
      yield* operation(Promotions.add({ ...promotion, code, renewals: 3 }));
      const cart: Cart = {
        products: [
          {
            ...World.cartProduct(product),
            addons: [{ productId: addon, quantity: 1 }],
            domain: HostName.make("ada.com"),
          },
        ],
        domains: [World.cartDomain("ada.com")],
        renewals: [],
        renewedServices: [],
        renewedNames: [],
        promotion: code,
      };
      const { later, year } = yield* inquiry(Store.quote(cart, as(id)));
      const { invoice } = yield* World.order(id, cart);
      yield* World.pay(invoice, "0");
      yield* World.work;
      const days = Array.makeBy(11, (month) =>
        CalendarDate.addMonths(CalendarDate.CalendarDate.make("2025-02-15"), month, 15),
      );
      const billed = yield* Effect.forEach(days, (day) =>
        Effect.gen(function* () {
          yield* World.liveThrough(day);
          const [renewal, ...others] = yield* World.unpaid(id);
          assert(renewal !== undefined);
          assert.deepStrictEqual(others, []);
          yield* World.pay(renewal, day);
          return { day, total: renewal.total };
        }),
      );

      const payments = Array.flatMap(year.payments, ({ count, each }) => Array.replicate(each, count));
      assert.deepStrictEqual(payments, [invoice.total, ...Array.map(billed, Struct.get("total"))]);
      assert.strictEqual(year.total, sumAll(payments));
      const [first] = billed;
      const last = Array.lastNonEmpty(billed);
      assert.deepStrictEqual(
        Array.map(later, ({ amount, from, months, until }) => [months, from, until, amount]),
        [
          [1, "2025-02-15", "2025-04-15", first.total],
          [1, "2025-05-15", null, last.total],
          [12, "2026-01-15", null, later[2]?.amount],
        ],
      );
      const items = sumAll(Array.map(year.items, Struct.get("amount")));
      assert.strictEqual(items - year.off + sumAll(Array.map(year.taxes, Struct.get("amount"))), year.total);
    }),
  );

  test.effect("ends when something is paid for in full, and tells nothing of what comes only once", () =>
    Effect.gen(function* () {
      const told = Effect.fnUntraced(function* (periods: number | null, cycle: "monthly" | "onetime") {
        const product = yield* World.addProduct({ prices: { [cycle]: 1000 }, values: { periods } });
        const { later, year } = yield* quote({ products: [{ ...World.cartProduct(product), cycle }] });
        return [...Array.map(later, ({ from, until }) => `${from} to ${until}`), `${year.total} in all`];
      });
      assert.deepStrictEqual(yield* told(3, "monthly"), ["2025-02-15 to 2025-03-15", "3000 in all"]);
      assert.deepStrictEqual(yield* told(1, "monthly"), ["1000 in all"]);
      assert.deepStrictEqual(yield* told(null, "onetime"), ["1000 in all"]);
    }),
  );

  test.effect("takes a promotion for one order of a customer only once, whichever of their accounts it is for", () =>
    Effect.gen(function* () {
      const { id, ownerId } = yield* World.addCustomer();
      const second = yield* World.addCustomer("Analytical Engines", { ownerId });
      const other = yield* World.addCustomer("Charles Babbage");
      const products = [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))];
      const [once, first] = [PromotionCode.make("ONCE"), PromotionCode.make("FIRST")];
      yield* operation(Promotions.add({ ...promotion, code: once, oncePerCustomer: true }));
      yield* operation(Promotions.add({ ...promotion, code: first, newCustomersOnly: true }));
      yield* World.order(id, { products, promotion: once });
      const refused = yield* Effect.forEach([id, second.id], (one) =>
        Effect.forEach([once, first], (code) => quote({ products, promotion: code }, as(one))),
      );
      const nothing = { off: 0, lowers: [], rate: null };
      for (const [ofOnce, ofFirst] of refused) {
        World.isWith(ofOnce, {
          total: 1000,
          promotion: { ...nothing, code: once, refusal: { rule: "promotion_once" } },
        });
        World.isWith(ofFirst, {
          total: 1000,
          promotion: { ...nothing, code: first, refusal: { rule: "promotion_new_customers" } },
        });
      }
      World.isWith(yield* quote({ products, promotion: first }, as(other.id)), { total: 900 });
    }),
  );

  test.effect("counts why a code is refused, once a day for each visitor", () =>
    Effect.gen(function* () {
      const products = [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))];
      const over = PromotionCode.make("OVER");
      const id = yield* operation(
        Promotions.add({
          ...promotion,
          code: over,
          endsOn: CalendarDate.CalendarDate.make("2025-01-01"),
          oncePerCustomer: true,
        }),
      );
      const from = (ip: string, code = over, isUndecided = false) =>
        quote({ products, promotion: code }, guest, isUndecided).pipe(Desk.as({ _tag: "Guest", ip }));
      const refusals = Effect.gen(function* () {
        yield* Tallies.use(({ write }) => write);
        return (yield* inquiry(PromotionSales.use(id))).refusals;
      });
      yield* from("192.0.2.1");
      yield* from("192.0.2.1");
      yield* from("192.0.2.2");
      // Whoever tries a code that nobody knows brings about nothing.
      yield* from("192.0.2.3", PromotionCode.make("GUESS"));
      // Nor does whoever still chooses, with a code that a link has brought.
      const { promotion: brought } = yield* from("192.0.2.4", over, true);
      assert.strictEqual(brought?.refusal?.rule, "promotion_over");
      assert.deepStrictEqual(yield* refusals, [{ rule: "promotion_over", times: 2 }]);

      yield* TestClock.adjust(Duration.days(2));
      yield* operation(Promotions.edit(id, { ...promotion, code: over, cycles: ["annually"] }));
      yield* from("192.0.2.1");
      assert.deepStrictEqual(yield* refusals, [
        { rule: "promotion_over", times: 2 },
        { rule: "promotion_other_cycle", times: 1 },
      ]);
    }),
  );

  test.effect(
    "lets nobody find a code by trying, and whoever has one ask with it as often as they change their mind",
    () =>
      Effect.gen(function* () {
        const products = [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))];
        yield* addPromotion("MINE", {});
        const ask = (code: string) => quote({ products, promotion: PromotionCode.make(code) }, guest, true);
        yield* Effect.repeat(ask("MINE"), { times: 100 });
        yield* Effect.forEach(Array.range(1, 60), (number) => ask(`GUESS-${number}`));
        // Whoever has guessed too often does not learn either that one is right.
        const refused = yield* Effect.all([Effect.flip(ask("GUESS-60")), Effect.flip(ask("MINE"))]);
        World.isWith(refused[0], { _tag: "TooMany", policy: "promotion", limit: 60, seconds: 60 });
        World.isWith(refused[1], { _tag: "TooMany" });
        yield* TestClock.adjust("1 second");
        assert.isNull((yield* ask("MINE")).promotion?.refusal);
      }),
  );

  test.effect("takes a promotion for some customers only from them", () =>
    Effect.gen(function* () {
      const { id: groupId } = yield* World.addGroup("Friends", {});
      const present = yield* World.addCustomer();
      const friend = yield* World.addCustomer("Grace Hopper", { groupId });
      const stranger = yield* World.addCustomer("Charles Babbage");
      const products = [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))];
      const { invoice } = yield* World.order(present.id, { products });
      yield* World.pay(invoice, "payment");
      yield* World.work;
      yield* addPromotion("PRESENT", { presentCustomersOnly: true });
      yield* addPromotion("FRIENDS", { groups: [groupId] });
      const answers = yield* Effect.forEach(["PRESENT", "FRIENDS"], (code) =>
        Effect.forEach([as(present.id), as(friend.id), as(stranger.id), guest], (buyer) =>
          quote({ products, promotion: PromotionCode.make(code) }, buyer).pipe(
            Effect.map(({ promotion: applied, total }) => applied?.refusal?.rule ?? total),
          ),
        ),
      );
      const [notPresent, notFriend] = ["promotion_present_customers", "promotion_other_customers"];
      assert.deepStrictEqual(answers, [
        [900, notPresent, notPresent, notPresent],
        [notFriend, 900, notFriend, notFriend],
      ]);
    }),
  );

  test.effect("takes a promotion for domains off what the order costs of them, and of nothing else", () =>
    Effect.gen(function* () {
      yield* operation(World.addExtension(".net", { registrar: "namesilo" }));
      const { id } = yield* World.addCustomer();
      yield* addPromotion("NAMES", {
        subject: { _tag: "Domains", extensions: [Extension.make(".com")], kinds: ["register"], years: [1] },
      });
      const promoted = PromotionCode.make("NAMES");
      const domains = [World.cartDomain("one.com"), World.cartDomain("two.net")];
      const lowered = yield* quote({ domains, promotion: promoted }, as(id));
      World.isWith(lowered, { total: 1080 + 1200 });
      // The cart says what the code is for, and which part of the price it takes off.
      World.isWith(lowered.promotion ?? {}, { off: 120, lowers: ["one.com"], rate: 10_000 });

      const products = [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))];
      const others: ReadonlyArray<Partial<Cart>> = [{ products }, { domains: [World.cartDomain("two.net")] }];
      const refused = yield* Effect.forEach(others, (cart) => quote({ ...cart, promotion: promoted }, as(id)));
      for (const { promotion: applied } of refused) {
        assert.deepStrictEqual<unknown>(applied, {
          code: promoted,
          off: 0,
          lowers: [],
          rate: null,
          refusal: { rule: "promotion_other_domains" },
        });
      }

      const { invoice } = yield* World.order(id, { domains, promotion: promoted });
      World.isWith(yield* World.invoiceNow(invoice.id), { total: 2280 });
      const { read } = yield* Database;
      const kept = yield* read.query.domains.findMany({ orderBy: { id: "asc" } });
      assert.deepStrictEqual(
        Array.map(kept, ({ firstAmount, recurringAmount }) => [firstAmount, recurringAmount]),
        [
          [1080, 1200],
          [1200, 1200],
        ],
      );
    }),
  );

  test.effect("says why a promotion cannot be used", () =>
    Effect.gen(function* () {
      const [named, other] = [
        yield* World.addProduct({ prices: { monthly: 1000, annually: 10_000 } }),
        yield* World.addProduct({ prices: { monthly: 1000 } }),
      ];
      yield* addPromotion("SOON", { startsOn: CalendarDate.addDays(World.begin, 1) });
      yield* addPromotion("GONE", { endsOn: CalendarDate.addDays(World.begin, -1) });
      yield* addPromotion("YEARS", { products: [named], cycles: ["annually"] });
      assert.deepStrictEqual(
        yield* Effect.all([
          reasonOf("SOON", named),
          reasonOf("GONE", named),
          reasonOf("YEARS", named),
          reasonOf("YEARS", other),
        ]),
        ["promotion_not_begun", "promotion_over", "promotion_other_cycle", "promotion_other_products"],
      );
    }),
  );

  test.effect("names no day for a domain that comes from elsewhere, as it is due once it expires", () =>
    Effect.gen(function* () {
      const { later } = yield* quote({
        domains: [World.cartDomain("bob.com"), World.cartDomain("ada.com", { kind: "transfer" })],
      });
      assert.deepStrictEqual<unknown>(
        Array.map(later, ({ from, months }) => [months, from]),
        [
          [12, "2026-01-15"],
          [12, null],
        ],
      );
    }),
  );

  test.effect("says of each part why it cannot be ordered, and what the rest costs without it", () =>
    Effect.gen(function* () {
      const [scarce, plan] = [
        yield* World.addProduct({ prices: { monthly: 1000 }, values: { stock: 1 } }),
        yield* World.addProduct({ prices: { monthly: 700 } }),
      ];
      const [item, other] = [World.cartProduct(scarce), World.cartProduct(plan)];
      const carts: ReadonlyArray<Partial<Cart>> = [
        { products: [item, item, other] },
        { products: [other], promotion: PromotionCode.make("NONE") },
        {
          products: [other],
          domains: [World.cartDomain("ada.org"), World.cartDomain("ada.com", { kind: "transfer" })],
        },
      ];
      const { id } = yield* World.addCustomer();
      const answers = yield* Effect.forEach(carts, (cart) =>
        Effect.gen(function* () {
          const { domains, products, promotion: applied, total } = yield* quote(cart, as(id));
          const refusals = Array.map([...products, ...domains], ({ refusal }) => refusal?.rule ?? null);
          const error = yield* Effect.flip(World.order(id, cart));
          return {
            refusals: [...refusals, applied?.refusal?.rule ?? null],
            total,
            ordered: error._tag === "Refused" ? [error.rule, error.part] : error._tag,
          };
        }),
      );
      assert.deepStrictEqual<unknown>(answers, [
        {
          refusals: ["products_in_stock", "products_in_stock", null, null],
          total: 700,
          ordered: ["products_in_stock", "products.0"],
        },
        { refusals: [null, "promotion_not_valid"], total: 700, ordered: ["promotion_not_valid", "promotion"] },
        {
          refusals: [null, "domain_not_offered", null, null],
          total: 1900,
          ordered: ["domain_not_offered", "domains.0"],
        },
      ]);
    }),
  );

  test.effect("changes nothing", () =>
    Effect.gen(function* () {
      const item = World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 }, values: { stock: 1 } }));
      World.isWith(yield* quote({ products: [item] }), { total: 1000, taxes: [] });
      World.isWith(yield* quote({ products: [item] }), { total: 1000, taxes: [] });
    }),
  );
});

const sell = (extension: string, registrar: RegistrarName | null) =>
  operation(
    Extensions.add({
      extension: Extension.make(extension),
      ...World.anExtension({ registrar }),
      prices: [
        { currency: World.usd, groupId: null, years: 1, register: Amount.make(900), transfer: null, renew: null },
      ],
    }),
  );

layer(World.layer, { buildPerTest: true })("The list of extensions", (test) => {
  test.effect("tells the categories that have something in them, and is searched by them", () =>
    Effect.gen(function* () {
      yield* sell(".co.uk", "namesilo");
      const extensions = [Extension.make(".co.uk")];
      yield* operation(Extensions.addCategory({ name: { en: "Nothing" }, extensions: [] }));
      const country = yield* operation(Extensions.addCategory({ name: { en: "Countries", de: "Länder" }, extensions }));
      yield* operation(Extensions.change({ extensions, label: "hot" }));
      const german: Shoppers.Visitor = { ...guest, language: "de" };
      const { categories, extensions: sold } = yield* inquiry(Store.extensions(german));
      assert.deepStrictEqual<unknown>(categories, [{ id: country, name: { text: "Länder", language: "de" } }]);
      assert.deepStrictEqual<unknown>(Array.map(sold, Struct.pick(["extension", "label", "categories"])), [
        { extension: ".com", label: null, categories: [] },
        { extension: ".co.uk", label: "hot", categories: [country] },
      ]);
      const found = yield* Store.findDomains({ wanted: World.wish("ada"), category: country }, guest);
      assert.deepStrictEqual<unknown>(Array.map(found.domains, Struct.get("name")), ["ada.co.uk"]);
      // What was found costs what the list says, also for whoever reads prices with taxes.
      const reader: Shoppers.Visitor = { ...guest, prices: "with_taxes" };
      const listing = yield* inquiry(Store.extensions(reader));
      const { domains, taxes } = yield* Store.findDomains({ wanted: World.wish("ada") }, reader);
      assert.deepStrictEqual(taxes, listing.taxes);
      assert.deepStrictEqual(Array.map(domains, Struct.get("extension")), listing.extensions);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A sale", (test) => {
  test.effect("is told only of an extension that costs less at first than later", () =>
    Effect.gen(function* () {
      const extensions = Array.map([".co.uk", ".org"], (extension) => Extension.make(extension));
      yield* Effect.forEach(extensions, (extension, index) =>
        operation(
          Extensions.add({
            extension,
            ...World.anExtension({ registrar: "namesilo" }),
            prices: [
              {
                currency: World.usd,
                groupId: null,
                years: 1,
                register: Amount.make(900),
                transfer: null,
                renew: Amount.make(900 + index * 300),
              },
            ],
          }),
        ),
      );
      yield* operation(Extensions.change({ extensions, label: "sale" }));
      const { extensions: sold } = yield* inquiry(Store.extensions(guest));
      assert.deepStrictEqual<unknown>(Array.map(sold, Struct.pick(["extension", "label"])), [
        { extension: ".com", label: null },
        { extension: ".co.uk", label: null },
        { extension: ".org", label: "sale" },
      ]);
    }),
  );
});

/** What somebody knows who has read these lines. */
const knownFrom = (lines: ReadonlyArray<FoundSoFar>) =>
  Option.map(Array.head(lines), (first) => Array.reduce(Array.drop(lines, 1), first, joined));

layer(World.layer, { buildPerTest: true })("The search for a domain", (test) => {
  test.effect("begins with the name that was typed and goes on with the other extensions", () =>
    Effect.gen(function* () {
      // Both registrars register names in other letters than a to z.
      yield* sell(".co.uk", "resellerclub");
      yield* operation(Writer.use((writer) => writer.update(tables.tlds).set({ registrar: "resellerclub" })));
      const { domains } = yield* World.Outside;
      yield* Ref.update(domains, (all) => HashMap.set(all, HostName.make("ada.com"), World.registered()));

      const both = [
        ["ada.com", "taken"],
        ["ada.co.uk", "available"],
      ];
      assert.deepStrictEqual(yield* search("Ada"), both);
      assert.deepStrictEqual(yield* search(" https://www.ADA.com/shop?q=1 "), both);
      assert.deepStrictEqual(yield* search("ada.co.uk"), Array.reverse(both));
      assert.deepStrictEqual(yield* search("ada.org"), [["ada.org", "not_offered"], ...both]);
      assert.deepStrictEqual(yield* search("bücher。com"), [
        ["xn--bcher-kva.com", "available"],
        ["xn--bcher-kva.co.uk", "available"],
      ]);
      const { questions } = yield* World.Outside;
      assert.strictEqual(yield* Effect.map(Ref.get(questions), Array.length), 5, "one question for each search");
    }),
  );

  test.effect(
    "knows domains that customers have here, asks the registry where there is no registrar, and does without a registrar that fails",
    () =>
      Effect.gen(function* () {
        yield* sell(".de", null);
        yield* sell(".net", "namecheap");
        const { id } = yield* World.addCustomer();
        yield* World.order(id, { domains: [World.cartDomain("ada.com")] });
        assert.deepStrictEqual(yield* search("ada"), [
          ["ada.com", "taken"],
          ["ada.de", "available"],
          ["ada.net", "unknown"],
        ]);
        const { trouble } = yield* World.Outside;
        yield* Ref.set(trouble, World.unreachable);
        assert.deepStrictEqual((yield* search("bob"))[0], ["bob.com", "unknown"]);
      }),
  );

  test.effect("tells of each name as soon as its registry has answered, whoever keeps the others waiting", () =>
    Effect.gen(function* () {
      yield* sell(".de", null);
      yield* sell(".org", null);
      const about = { wanted: World.wish("ada") };
      const seen = Effect.fnUntraced(function* (until: string) {
        const answers = yield* Store.followDomains(about, guest);
        return yield* answers.pipe(
          Stream.takeUntil(({ awaited }) => Array.join(awaited, " ") === until),
          Stream.runCollect,
        );
      });

      const all = yield* seen("");
      assert.deepStrictEqual<unknown>(
        Option.map(Array.head(all), ({ awaited, domains }) => [awaited, Array.map(domains, Struct.get("name"))]),
        Option.some([
          ["ada.com", "ada.de", "ada.org"],
          ["ada.com", "ada.de", "ada.org"],
        ]),
        "all names stand there at once",
      );
      assert.strictEqual(all.length, 4, "once more for each registry");
      const found = yield* Store.findDomains(about, guest);
      assert.deepStrictEqual(knownFrom(all), Option.some({ ...found, awaited: [] }));

      const registries = yield* Registries;
      const kept = yield* seen("ada.de").pipe(
        Effect.provideService(Registries, {
          ...registries,
          rdapServer: (topLevel) => (topLevel === "de" ? Effect.never : registries.rdapServer(topLevel)),
        }),
      );
      assert.deepStrictEqual(
        Option.map(
          knownFrom(kept),
          flow(
            Struct.get("domains"),
            Array.map(({ state }) => state),
          ),
        ),
        Option.some(["available", "unknown", "available"]),
      );
    }),
  );

  test.effect("tells of a long list as well, and asks for its names in portions", () =>
    Effect.gen(function* () {
      yield* sell(".de", null);
      const names = Array.map(Array.range(1, 120), (index) => HostName.make(`ada${index}.com`));
      const { domains, questions } = yield* World.Outside;
      yield* Ref.update(domains, (all) =>
        all.pipe(
          HashMap.set(HostName.make("ada7.com"), World.registered({ isLocked: true })),
          HashMap.set(HostName.make("ada8.com"), World.registered({ isLocked: true })),
          HashMap.set(HostName.make("ada90.com"), World.registered({ isLocked: true })),
        ),
      );
      const list = [...names, HostName.make("ada.de"), HostName.make("ada.org")];
      const registries = yield* Registries;
      const lines = yield* Store.followNames(list, guest).pipe(
        Stream.unwrap,
        Stream.runCollect,
        // Whoever has the first of them can take its lock off, and the registry keeps the others.
        Effect.provideService(Registries, {
          ...registries,
          rdap: (server, name) =>
            Effect.map(registries.rdap(server, name), (answer) =>
              name === "ada7.com"
                ? answer
                : { ...answer, text: String.replace("client transfer", "server transfer")(answer.text) },
            ),
        }),
      );
      const { awaited, domains: found } = Option.getOrThrow(knownFrom(lines));
      assert.deepStrictEqual(awaited, []);
      assert.deepStrictEqual(Array.map(found, Struct.get("name")), list);
      assert.deepStrictEqual(
        Array.map(["ada1.com", "ada7.com", "ada8.com", "ada90.com", "ada120.com", "ada.de", "ada.org"], (name) =>
          Option.getOrNull(
            Option.map(
              Array.findFirst(found, (one) => one.name === name),
              Struct.get("state"),
            ),
          ),
        ),
        ["available", "taken", "stuck", "taken", "available", "available", "not_offered"],
        "only the first ones are looked at one by one",
      );
      assert.strictEqual(yield* Effect.map(Ref.get(questions), Array.length), 3, "a registrar has 50 names at once");

      yield* Effect.replicateEffect(Store.followNames(list, guest), 19, { discard: true });
      const refused = yield* Effect.flip(Store.followNames(list, guest));
      World.isWith(refused, { _tag: "TooMany", policy: "domain lists", limit: 20, seconds: 3600 });
      assert.lengthOf(yield* search("ada"), 2, "a search is counted for itself");
    }),
  );

  test.effect("takes some words for a name, and is narrowed down by an extension or by length", () =>
    Effect.gen(function* () {
      yield* sell(".org", "namesilo");
      yield* sell(".net", "namesilo");
      const wanted = World.wish("Tokyo Ramen Shop");
      const org = Extension.make(".org");
      const found = (narrowing: Partial<Narrowing>, about = wanted) =>
        Effect.gen(function* () {
          const names = yield* Store.findDomains({ wanted: about, ...narrowing }, guest);
          const ideas = yield* Store.suggestDomains({ wanted: about, ...narrowing }, guest);
          return [Array.map(names.domains, Struct.get("name")), Array.map(ideas.domains, Struct.get("name"))];
        });
      yield* World.setRules({ suggestions: 4 });
      assert.deepStrictEqual<unknown>(yield* found({}), [
        ["tokyoramenshop.com", "tokyoramenshop.org", "tokyoramenshop.net"],
        ["tokyo-ramen-shop.com", "tokyo-ramen-shop.org", "tokyoramen.com", "tokyo-ramen-shop.net"],
      ]);
      assert.deepStrictEqual<unknown>(yield* found({ extension: org }), [
        ["tokyoramenshop.org"],
        ["tokyo-ramen-shop.org", "tokyoramen.org", "tokyoshop.org", "ramenshop.org"],
      ]);
      assert.deepStrictEqual<unknown>(yield* found({ extension: org, longest: 9 }), [
        [],
        ["tokyoshop.org", "ramenshop.org"],
      ]);
      // A whole name is found all the same.
      assert.deepStrictEqual<unknown>(yield* found({ extension: org, longest: 3 }, World.wish("cafe.com")), [
        ["cafe.com"],
        [],
      ]);
      yield* World.setRules({ suggestedExtensions: [".net"] });
      assert.deepStrictEqual<unknown>(
        yield* found({ longest: 10 }),
        [[], ["tokyoramen.net", "tokyoshop.net", "ramenshop.net"]],
        "in the extensions of the operator",
      );
      assert.deepStrictEqual<unknown>(
        yield* found({ extension: org, longest: 10 }),
        [[], ["tokyoramen.org", "tokyoshop.org", "ramenshop.org"]],
        "unless the visitor chooses another one",
      );
    }),
  );

  test.effect("is refused if it is no name, or comes too often", () =>
    Effect.gen(function* () {
      const decode = Schema.decodeEffect(WantedDomain);
      yield* Effect.forEach(["", " - ", ".com", "&?", String.repeat(16)("shop ")], (text) => Effect.flip(decode(text)));
      const refused = yield* Effect.flip(Effect.forEach(Array.range(1, 70), () => search("ada")));
      World.isWith(refused, { _tag: "TooMany", policy: "domains", limit: 60, seconds: 60 });
    }),
  );
});
