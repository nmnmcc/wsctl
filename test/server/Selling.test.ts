import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schema, String, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Recurring } from "#domain/Cycle";
import { NotFound } from "#domain/Errors";
import type { CustomerId, ProductId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { DomainsInPromotion } from "#domain/Promotions";
import {
  Assortment,
  Choosable,
  type Sale,
  SaleQuote,
  type SaleReading,
  type Sold,
  SoldCart,
  type SoldProduct,
} from "#domain/Selling";
import { CountryCode, Slug } from "#domain/Text";
import * as Affiliates from "#server/Affiliates";
import * as Bundles from "#server/Bundles";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Notes from "#server/Notes";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OrderList from "#server/OrderList";
import * as Orders from "#server/Orders";
import * as Payments from "#server/Payments";
import * as Products from "#server/Products";
import * as Selling from "#server/Selling";
import * as ServiceList from "#server/ServiceList";
import * as Store from "#server/Store";

import { addAdmin, asAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const exact = { onExcessProperty: "error" } as const;
const reading = <A, E, R>(id: CustomerId, effect: Effect.Effect<A, E, R>) => inquiry(ofAccount(id)(effect));
const refusal = <A, E extends object, R>(effect: Effect.Effect<A, E, R>, rule: string) =>
  Effect.map(Effect.flip(effect), (error) => World.isWith(error, { _tag: "Refused", rule }));

type Wanted = Partial<typeof SoldCart.Encoded>;

const cartWith = (wanted: Wanted) =>
  Schema.decodeEffect(SoldCart)({ products: [], domains: [], reduction: null, ...wanted });

/** Sells something as a shop does it by default, unless something else is said. */
const sell = (id: CustomerId, wanted: Wanted, values: Partial<Sale> = {}) =>
  Effect.gen(function* () {
    const cart = yield* cartWith(wanted);
    return yield* Selling.sell(id, {
      cart,
      registrant: World.registrant,
      gateway: null,
      notes: "",
      remark: "",
      affiliateId: null,
      isAccepted: false,
      isConfirmed: true,
      invoicing: { _tag: "Sent" },
      ...values,
    });
  });

const sold = (productId: ProductId, cycle?: Recurring, values: Partial<typeof SoldProduct.Encoded> = {}) => ({
  ...World.cartProduct(productId, cycle),
  addons: [],
  fees: null,
  ...values,
});

const partOf = (productId: ProductId) => ({
  content: { _tag: "Product", productId, cycle: "monthly", quantity: 1, choices: [], addons: [] } as const,
  discount: null,
});

/** Where the invoice of an order stands now. */
const statusOf = ({ invoice }: Pick<Sold, "invoice">) =>
  invoice === null ? Effect.succeed(null) : Effect.map(World.invoiceNow(invoice.id), Struct.get("status"));

const servicesOf = (customerId: CustomerId) =>
  Effect.map(inquiry(ServiceList.list({ customerId })), Struct.get("entries"));

layer(World.layer, { buildPerTest: true })("What staff sell", (test) => {
  test.effect("is due as soon as it can be paid, or on the day that they say", () =>
    Effect.gen(function* () {
      yield* Payments.saveGateway({ name: "banktransfer", enabled: true, settings: World.bankAccount });
      const { id } = yield* World.addCustomer();
      const products = [sold(yield* World.addProduct({ prices: { monthly: 1000 } }))];
      const dueOn = (values: Partial<Sale> = {}) =>
        Effect.flatMap(sell(id, { products }, values), ({ invoice }) =>
          invoice === null ? Effect.succeed(null) : Effect.map(World.invoiceNow(invoice.id), Struct.get("dueOn")),
        );
      const told = (reader: SaleReading) =>
        Effect.map(
          Effect.flatMap(cartWith({ products }), (cart) => reading(id, Selling.quote(cart, reader))),
          Struct.get("dueOn"),
        );
      // Staff read the day before they place the order.
      assert.strictEqual(yield* told({ language: "en" }), "2025-01-22");
      assert.strictEqual(yield* dueOn(), "2025-01-22");
      assert.strictEqual(yield* told({ language: "en", gateway: "stripe" }), "2025-01-15");
      assert.strictEqual(yield* dueOn({ gateway: "stripe" }), "2025-01-15");
      assert.strictEqual(yield* dueOn({ dueOn: CalendarDate.make("2025-02-01") }), "2025-02-01");
      yield* refusal(dueOn({ dueOn: CalendarDate.make("2025-01-14") }), "due_too_early");
    }),
  );

  test.effect("can cost what was agreed, in a cycle that the catalogue does not have", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const backup = yield* World.addAddon(plan, 200, 0);
      const agreed = sold(plan, "annually", {
        fees: { price: 9000, setup: 500 },
        addons: [{ productId: backup, quantity: 1, fees: { price: 700, setup: 0 } }],
      });
      const domain = { ...World.cartDomain("ada.com"), years: 2, fees: { first: 100, renewal: 1900 } };
      const cart = yield* cartWith({ products: [agreed], domains: [domain] });
      const quote = yield* reading(id, Selling.quote(cart, { language: "en" }));
      yield* Schema.decodeEffect(Schema.toType(SaleQuote), exact)(quote);
      assert.strictEqual(quote.total, 10_300);
      assert.deepStrictEqual(
        Array.map(quote.later, ({ amount, months, until }) => [amount, months, until]),
        [
          [9700, 12, null],
          [1900, 24, null],
        ],
      );

      // Who reads it need not write days as the customer does.
      const times = (reader: SaleReading) =>
        Effect.map(reading(id, Selling.quote(cart, reader)), ({ products }) =>
          String.replaceAll(/\s/gu, " ")(products[0]?.lines[0]?.details[1] ?? ""),
        );
      assert.strictEqual(yield* times({ language: "en" }), "15 Jan 2025 – 14 Jan 2026");
      assert.strictEqual(
        yield* times({ language: "en", region: CountryCode.make("US") }),
        "Jan 15, 2025 – Jan 14, 2026",
      );

      yield* sell(id, { products: [agreed], domains: [domain] });
      const [invoice] = yield* World.unpaid(id);
      assert.strictEqual(invoice?.total, 10_300);
      const services = yield* servicesOf(id);
      assert.sameMembers(
        Array.map(services, ({ recurring }) => recurring.amount as number),
        [9000, 700],
      );
      const registered = yield* World.onlyDomain;
      World.isWith(registered, { years: 2, firstAmount: 100, recurringAmount: 1900 });
    }),
  );

  test.effect("is refused at the price of the catalogue in a cycle that has none", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const free = yield* World.addProduct({ prices: {}, values: { payType: "free" } });
      yield* refusal(sell(id, { products: [sold(plan, "annually")] }), "cycle_not_offered");
      const fees = { price: 1, setup: 0 };
      yield* refusal(sell(id, { products: [sold(free, "monthly", { fees })] }), "cycle_not_offered");
      yield* refusal(
        sell(id, { domains: [{ ...World.cartDomain("ada.unknown"), fees: { first: 1, renewal: 1 } }] }),
        "domain_not_offered",
      );
    }),
  );

  test.effect("can be hidden from the store", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 }, values: { status: "unlisted" } });
      const secret = yield* World.addAddon(plan, 200, 0, "monthly", { status: "unlisted" });
      const assortment = yield* reading(id, Selling.assortment);
      yield* Schema.decodeEffect(Schema.toType(Assortment), exact)(assortment);
      World.isWith(assortment.products[0], { id: plan, isHidden: true });
      const choosable = yield* reading(id, Selling.choosable(plan, "monthly"));
      yield* Schema.decodeEffect(Schema.toType(Choosable), exact)(choosable);
      assert.deepStrictEqual(Array.map(choosable.addons, Struct.get("id")), [secret]);

      const addons = [{ productId: secret, quantity: 1, fees: null }];
      yield* sell(id, { products: [sold(plan, "monthly", { addons })] });
      assert.lengthOf(yield* servicesOf(id), 2);
      const own = { ...World.cartProduct(plan), addons: [{ productId: secret, quantity: 1 }] };
      yield* refusal(World.order(id, { products: [own] }), "addon_not_offered");
    }),
  );

  test.effect("can have add-ons that the store does not show while a product is ordered", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const always = yield* World.addAddon(plan, 200, 0);
      const later = yield* World.addAddon(plan, 300, 0);
      const { stock: _, ...rest } = yield* inquiry(Products.view(plan));
      const addons = Array.map([always, later], (addon) => ({ id: addon, atOrder: addon === always }));
      yield* operation(Products.edit(plan, { ...rest, addons }));
      const shown = yield* inquiry(Store.product(Slug.make("plan-1"), { customerId: null, language: "en" }));
      assert.deepStrictEqual(Array.map(shown.addons, Struct.get("id")), [always]);
      const own = { ...World.cartProduct(plan), addons: [{ productId: later, quantity: 1 }] };
      yield* refusal(World.order(id, { products: [own] }), "addon_not_offered");

      // Staff can add it at once, and customers once they have the service.
      const chosen = [{ productId: later, quantity: 1, fees: null }];
      yield* sell(id, { products: [sold(plan, "monthly", { addons: chosen })] });
      assert.lengthOf(yield* servicesOf(id), 2);
      const { id: parentId } = yield* World.running((yield* World.addCustomer("Ben")).id, plan);
      const { customerId } = yield* World.serviceNow(parentId);
      yield* World.order(customerId, { products: [{ ...World.cartProduct(later), parentId, domain: null }] });
      assert.lengthOf(yield* servicesOf(customerId), 2);
    }),
  );

  test.effect("is told in the language of whoever asks, while the invoice has that of the customer", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const agreed = sold(yield* World.addProduct({ prices: { monthly: 1000 } }), "monthly", {
        fees: { price: 1000, setup: 500 },
      });
      const cart = yield* cartWith({ products: [agreed] });
      const linesIn = (language: Language) =>
        Effect.map(reading(id, Selling.quote(cart, { language })), ({ products }) =>
          Array.map(
            Array.flatMap(products, ({ lines }) => lines),
            ({ name }) => name,
          ),
        );
      assert.include(yield* linesIn("de"), "Plan 1 – Einrichtungsgebühr");
      assert.include(yield* linesIn("en"), "Plan 1 – setup fee");
      yield* sell(id, { products: [agreed] });
      const [invoice] = yield* World.unpaid(id);
      assert.include(
        Array.map(invoice?.items ?? [], ({ description }) => description),
        "Plan 1 – setup fee",
      );
    }),
  );

  test.effect("can have a discount that nobody else gets", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const products = [sold(plan)];
      const reduction = {
        _tag: "Own" as const,
        discount: { _tag: "Percent" as const, rate: 25_000 },
        recurring: true,
        renewals: 1,
      };
      const quote = yield* reading(id, Selling.quote(yield* cartWith({ products, reduction }), { language: "en" }));
      assert.strictEqual(quote.total, 750);
      // The first renewal is the last one with the discount.
      assert.deepStrictEqual(
        Array.map(quote.later, ({ amount, from, until }) => [amount, from, until]),
        [
          [750, "2025-02-15", "2025-02-15"],
          [1000, "2025-03-15", null],
        ],
      );
      yield* sell(id, { products, reduction });
      const [invoice] = yield* World.unpaid(id);
      assert.strictEqual(invoice?.total, 750);

      const bob = yield* World.addCustomer("Bob");
      const { promotion } = yield* inquiry(
        Effect.flatMap(OrderList.list({ customerId: id }), ({ entries }) =>
          Effect.flatMap(Effect.fromOption(Array.head(entries)), (order) => Orders.staffView(order.id)),
        ),
      );
      assert.isNotNull(promotion);
      const again = { products, reduction: { _tag: "Code" as const, code: promotion?.code ?? "" } };
      yield* refusal(sell(bob.id, again), "promotion_not_valid");
      const yen = { ...reduction, discount: { _tag: "Fixed" as const, amounts: { JPY: 5 } } };
      yield* refusal(sell(bob.id, { products, reduction: yen }), "promotion_not_valid");
    }),
  );

  test.effect("can have a discount for one of its products, or for its domains alone", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const other = yield* World.addProduct({ prices: { monthly: 3000 } });
      const order = { products: [sold(plan), sold(other)], domains: [World.cartDomain("ada.com")] };
      const costing = (range: {
        readonly products?: ReadonlyArray<ProductId>;
        readonly domains?: DomainsInPromotion;
      }) =>
        Effect.gen(function* () {
          const reduction = {
            _tag: "Own" as const,
            discount: { _tag: "Percent" as const, rate: 50_000 },
            recurring: false,
            renewals: null,
            ...range,
          };
          const cart = yield* cartWith({ ...order, reduction });
          const { promotion } = yield* reading(id, Selling.quote(cart, { language: "en" }));
          return { off: promotion?.off, reduction };
        });
      const { off: ofPlan, reduction } = yield* costing({ products: [plan] });
      assert.strictEqual(ofPlan, 500);
      const { total } = yield* reading(
        id,
        Selling.quote(yield* cartWith({ domains: order.domains }), { language: "en" }),
      );
      const { off: ofDomain } = yield* costing({ domains: { extensions: [], kinds: [], years: [] } });
      assert.strictEqual(ofDomain, total / 2);

      // What is said of it before is what the invoice then has.
      const quote = yield* reading(id, Selling.quote(yield* cartWith({ ...order, reduction }), { language: "en" }));
      yield* sell(id, { ...order, reduction });
      const [invoice] = yield* World.unpaid(id);
      assert.strictEqual(invoice?.total, quote.total);
    }),
  );

  test.effect("can be a bundle at its price, if it is there as a whole", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const mail = yield* World.addProduct({ prices: { monthly: 500 } });
      const bundleId = yield* operation(
        Bundles.add({
          name: { en: "Good start" },
          slug: Slug.make("start"),
          description: {},
          groupId: null,
          parts: [partOf(plan), partOf(mail)],
          sums: { [World.usd]: Amount.make(1200) },
          recurring: false,
          startsOn: null,
          endsOn: null,
          maxUses: 1,
        }),
      );
      const offered = Effect.map(World.onAccount(id, Selling.assortment), Struct.get("bundles"));
      World.isWith((yield* offered)[0], { id: bundleId, price: World.dollars(1200) });
      const both = {
        products: [
          sold(plan, "monthly", { bundled: { bundleId, set: "1", part: 0 } }),
          sold(mail, "monthly", { bundled: { bundleId, set: "1", part: 1 } }),
        ],
      };
      const quote = Effect.fnUntraced(function* (wanted: Wanted) {
        return yield* reading(id, Selling.quote(yield* cartWith(wanted), { language: "en" }));
      });
      assert.strictEqual((yield* quote(both)).total, 1200);
      const half = { products: Array.take(both.products, 1) };
      yield* refusal(quote(half), "bundle_incomplete");
      yield* refusal(sell(id, half), "bundle_incomplete");

      const placed = yield* sell(id, both);
      World.isWith(yield* inquiry(Orders.staffView(placed.id)), {
        bundles: [{ id: bundleId, name: { en: "Good start" } }],
      });
      // It could be ordered once.
      yield* refusal(sell(id, both), "bundle_not_offered");
      assert.deepStrictEqual(yield* offered, []);
    }),
  );

  test.effect("can have been brought by an affiliate, who earns with it", () =>
    Effect.gen(function* () {
      yield* World.setRules({ affiliates: true });
      const { id } = yield* World.addCustomer();
      const affiliate = yield* World.addCustomer("Grace Hopper");
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const wanted = { products: [sold(plan)] };
      yield* refusal(sell(id, wanted, { affiliateId: affiliate.id }), "affiliate_unknown");
      yield* World.onAccount(affiliate.id, Affiliates.join());
      yield* refusal(sell(id, wanted, { affiliateId: id }), "affiliate_is_customer");
      const { id: orderId, invoice } = yield* sell(id, wanted, { affiliateId: affiliate.id });
      World.isWith((yield* inquiry(Orders.staffView(orderId))).affiliate ?? undefined, { name: "Grace Hopper" });
      yield* World.pay({ id: (yield* Effect.fromNullishOr(invoice)).id, customerId: id }, "payment");
      const { entries } = yield* World.onAccount(affiliate.id, Affiliates.commissionList({}));
      assert.deepStrictEqual(Array.map(entries, Struct.get("amount")), [World.dollars(100)]);
    }),
  );

  test.effect("comes with what staff write down for each other", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const clerk = asAdmin(yield* addAdmin("Clara"));
      const products = [sold(yield* World.addProduct({ prices: { monthly: 1000 } }))];
      const { id: orderId } = yield* clerk(sell(id, { products }, { remark: "Agreed on the phone" }));
      const { entries } = yield* clerk(inquiry(Notes.list({ about: orderId })));
      assert.deepStrictEqual(
        Array.map(entries, ({ about, title }) => [about?._tag, title]),
        [["Order", "Agreed on the phone"]],
      );
    }),
  );

  test.effect("can be accepted at once, and stay without mails", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 }, setup: "accept" });
      const products = [sold(plan)];
      yield* sell(id, { products }, { isAccepted: true, isConfirmed: false, invoicing: { _tag: "Silent" } });
      const [unpaid] = yield* World.unpaid(id);
      assert.strictEqual(unpaid?.total, 1000);
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("OrderConfirmation"), 0);
      assert.strictEqual(yield* World.mailsOf("InvoiceCreated"), 0);
      const { entries } = yield* inquiry(OrderList.list({ customerId: id }));
      assert.deepStrictEqual(Array.map(entries, Struct.get("status")), ["active"]);
      assert.deepStrictEqual(Array.map(yield* servicesOf(id), Struct.get("status")), ["active"]);

      yield* sell(id, { products });
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("OrderConfirmation"), 1);
      assert.strictEqual(yield* World.mailsOf("InvoiceCreated"), 1);
    }),
  );

  test.effect("is paid at once with a kept card, and stands all the same if that is declined", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const chargedTo = Effect.fnUntraced(function* (token: string) {
        yield* World.addPayMethod(id, token);
        const { payMethods } = yield* reading(id, Selling.assortment);
        const payMethodId = yield* Effect.fromOption(Array.last(payMethods));
        return yield* sell(
          id,
          { products: [sold(plan)] },
          { invoicing: { _tag: "Charged", payMethodId: payMethodId.id } },
        );
      });
      const paid = yield* chargedTo("card");
      assert.isNull(paid.refusal);
      const declined = yield* chargedTo("empty");
      assert.strictEqual(declined.refusal?.rule, "module_refused");
      assert.deepStrictEqual([yield* statusOf(paid), yield* statusOf(declined)], ["paid", "unpaid"]);
      assert.strictEqual((yield* reading(id, Selling.assortment)).owed?.amount, Amount.make(1000));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("InvoiceCreated"), 0);
    }),
  );

  test.effect("is placed only if what is to be charged is the customer's", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const bob = yield* World.addCustomer("Bob");
      yield* World.addPayMethod(bob.id);
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { payMethods } = yield* reading(bob.id, Selling.assortment);
      const [method] = payMethods;
      const invoicing = {
        _tag: "Charged" as const,
        payMethodId: yield* Effect.map(Effect.fromNullishOr(method), Struct.get("id")),
      };
      assert.instanceOf(yield* Effect.flip(sell(id, { products: [sold(plan)] }, { invoicing })), NotFound);
      assert.lengthOf(yield* servicesOf(id), 0);
    }),
  );

  test.effect("is delivered without an invoice, and paid for from the next period on", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { invoice } = yield* sell(
        id,
        {
          products: [sold(plan)],
          domains: [{ ...World.cartDomain("ada.com"), fees: null }],
        },
        { invoicing: { _tag: "None" } },
      );
      assert.isNull(invoice);
      yield* World.work;
      const [service] = yield* servicesOf(id);
      World.isWith(service, { status: "active", nextDue: "2025-02-15" });
      World.isWith(yield* World.onlyDomain, { status: "active", nextDue: "2026-01-15" });
      assert.lengthOf(yield* World.unpaid(id), 0);
      const { entries } = yield* inquiry(OrderList.list({ customerId: id }));
      World.isWith(entries[0], { status: "active", invoice: null });
      yield* World.liveThrough("2025-02-10");
      const [renewal] = yield* World.unpaid(id);
      assert.strictEqual(renewal?.total, 1000);
    }),
  );

  test.effect("is nothing to a customer whose account is closed, nor more than there is", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Gone", { status: "closed" });
      const bob = yield* World.addCustomer("Bob");
      const plan = yield* World.addProduct({ prices: { monthly: 1000 }, values: { stock: 1 } });
      const products = [sold(plan)];
      yield* refusal(sell(id, { products }), "account_closed");
      yield* sell(bob.id, { products });
      yield* refusal(sell(bob.id, { products }), "products_in_stock");
      yield* operation(Writer.use((writer) => writer.update(tables.products).set({ status: "retired" })));
      yield* refusal(sell(bob.id, { products }), "product_not_available");
    }),
  );
});
