import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import { Amount } from "#domain/Amount";
import type { Cart } from "#domain/Cart";
import type { CustomerId, ProductId, ServiceId } from "#domain/Ids";
import { PromotionCode, type PromotionInput } from "#domain/Promotions";
import { Rate } from "#domain/Rate";
import { CurrencyCode } from "#domain/Text";
import { inquiry, operation } from "#server/Operation";
import * as Pricing from "#server/Pricing";
import * as Promotions from "#server/Promotions";
import * as PromotionSales from "#server/PromotionSales";
import * as Store from "#server/Store";
import * as Upgrades from "#server/Upgrades";

import * as World from "../support/world.ts";

const code = PromotionCode.make("LESS");
const half = { _tag: "Percent", rate: Rate.make(50_000) } as const;
const dollars = (amount: number) => ({ [World.usd]: Amount.make(amount) });

const addPromotion = (values: Partial<PromotionInput>) =>
  operation(
    Promotions.add({
      code,
      discount: half,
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
    }),
  );

/** What the cart of a customer costs with the code, and why that may take nothing off. */
const quoted = (customerId: CustomerId, cart: Partial<Cart>) =>
  Effect.map(
    inquiry(
      Store.quote(
        { products: [], domains: [], renewals: [], renewedServices: [], renewedNames: [], promotion: code, ...cart },
        { customerId, language: "en" },
      ),
    ),
    ({ promotion, total }) => ({
      total,
      off: promotion?.off ?? null,
      rule: promotion?.refusal?.rule ?? null,
      detail: promotion?.refusal?.detail ?? null,
    }),
  );

const wrong = (rule: string, detail: string | null = null) => ({ off: 0, rule, detail });

/** Two plans of which the second costs four times as much, and a service on the first. */
const running = Effect.gen(function* () {
  const small = yield* World.addProduct({ prices: { monthly: 1000 } });
  const big = yield* World.addProduct({ prices: { monthly: 4000 }, package: "business" });
  yield* World.makeExchangeable(small, big);
  const { id: customerId } = yield* World.addCustomer();
  const { id } = yield* World.running(customerId, small);
  return { small, big, customerId, id };
});

const change = (productId: ProductId, promotion = code) =>
  ({ productId, cycle: "monthly", quantity: 1, choices: [], promotion }) as const;
const changed = (customerId: CustomerId, id: ServiceId, productId: ProductId) =>
  Effect.map(World.onAccount(customerId, Upgrades.quote(id, change(productId))), ({ due, promotion }) => ({
    due: due.amount,
    off: promotion?.off.amount ?? null,
    rule: promotion?.refusal?.rule ?? null,
  }));

layer(World.layer, { buildPerTest: true })("A code for changes", (test) => {
  test.effect("takes off what is due for one, and leaves what the service costs then", () =>
    Effect.gen(function* () {
      const { big, customerId, id } = yield* running;
      const promotionId = yield* addPromotion({ subject: { _tag: "Changes" }, products: [big], cycles: ["monthly"] });
      World.isWith(yield* changed(customerId, id, big), { due: 1500, off: 1500, rule: null });
      const invoice = yield* World.onAccount(
        customerId,
        Upgrades.order(id, { ...change(big), total: Amount.make(1500) }),
      );
      assert(invoice !== undefined);
      const [line] = (yield* World.invoiceNow(invoice.id)).items;
      World.isWith(line, { amount: 1500, parts: [] });
      assert.include(line?.description ?? "", "LESS");
      yield* World.pay(invoice, "change");
      yield* World.work;
      World.isWith(yield* World.serviceNow(id), { productId: big, recurringAmount: 4000, promotionId: null });
      // What it brought in counts for it like what is new.
      const { income, off, sold } = yield* inquiry(PromotionSales.use(promotionId));
      assert.deepStrictEqual([income.amount, off.amount], [1500, 1500]);
      assert.deepStrictEqual(Array.map(sold, Struct.pick(["cycle", "orders"])), [{ cycle: "monthly", orders: 1 }]);
    }),
  );

  test.effect("says why it is not good for one, which costs what it always does then", () =>
    Effect.gen(function* () {
      const { big, customerId, id, small } = yield* running;
      const is = (rule: string) =>
        Effect.map(changed(customerId, id, big), (found) => World.isWith(found, { due: 3000, off: 0, rule }));
      yield* is("promotion_not_valid");
      const promotionId = yield* addPromotion({});
      const now = (values: Partial<PromotionInput>) =>
        Effect.gen(function* () {
          const { id: _, standing: __, uses: ___, ...before } = yield* inquiry(Promotions.view(promotionId));
          yield* operation(Promotions.edit(promotionId, { ...before, ...values }));
        });
      yield* is("promotion_for_orders");
      yield* now({ subject: { _tag: "Changes" }, products: [small] });
      yield* is("promotion_other_change");
      yield* now({ products: [], cycles: ["annually"] });
      yield* is("promotion_other_change");
      yield* now({ cycles: [], minimum: dollars(3001) });
      yield* is("promotion_minimum");
      World.isWith(yield* Effect.flip(World.onAccount(customerId, Upgrades.order(id, change(big)))), {
        rule: "promotion_minimum",
        part: "promotion",
      });
      // Nothing in a cart is a change.
      World.isWith(yield* quoted(customerId, { products: [World.cartProduct(small)] }), wrong("promotion_for_changes"));
    }),
  );

  test.effect("does nothing for a change that costs nothing", () =>
    Effect.gen(function* () {
      const { big, customerId, small } = yield* running;
      const { id } = yield* World.running(customerId, big);
      yield* addPromotion({ subject: { _tag: "Changes" } });
      World.isWith(yield* changed(customerId, id, small), { due: 0, off: 0, rule: "promotion_nothing_due" });
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A code for renewals of domains", (test) => {
  test.effect("takes off the years that an order renews, and no registration", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      const { customerId } = domain;
      const promotionId = yield* addPromotion({
        subject: { _tag: "Domains", extensions: [], kinds: ["renew"], years: [] },
      });
      const renewals = [{ domainId: domain.id, years: 1 }];
      World.isWith(yield* quoted(customerId, { renewals }), { total: 600, off: 600, rule: null });
      World.isWith(
        yield* quoted(customerId, { domains: [World.cartDomain("new.com")] }),
        wrong("promotion_other_domains"),
      );
      const { invoice } = yield* World.order(customerId, { renewals, promotion: code });
      assert.strictEqual(invoice.total, 600);
      assert.include((yield* World.invoiceNow(invoice.id)).items[0]?.description ?? "", "LESS");
      yield* World.pay(invoice, "renewal");
      yield* World.work;
      // The next one costs what it always did.
      World.isWith(yield* World.domainNow(domain.id), {
        recurringAmount: domain.recurringAmount,
        nextDue: "2027-01-15",
      });
      const { income, off } = yield* inquiry(PromotionSales.use(promotionId));
      assert.deepStrictEqual([income.amount, off.amount], [600, 600]);
    }),
  );

  test.effect("is for the extensions and the years that it names", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      yield* addPromotion({ subject: { _tag: "Domains", extensions: [], kinds: [], years: [2] } });
      World.isWith(
        yield* quoted(domain.customerId, { renewals: [{ domainId: domain.id, years: 1 }] }),
        wrong("promotion_other_domains"),
      );
    }),
  );
});

layer(World.layer, { buildPerTest: true })("What a code asks of an order", (test) => {
  test.effect("is a sum before it takes anything off, in each currency that it is for", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.addCustomer();
      yield* addPromotion({ minimum: dollars(2000) });
      const some = (count: number) => quoted(id, { products: Array.makeBy(count, () => World.cartProduct(product)) });
      World.isWith(yield* some(1), { total: 1000, ...wrong("promotion_minimum", "US$20.00") });
      World.isWith(yield* some(2), { total: 1000, off: 1000, rule: null, detail: null });
      // A domain counts although nothing is off it.
      World.isWith(
        yield* quoted(id, { products: [World.cartProduct(product)], domains: [World.cartDomain("one.com")] }),
        { total: 1700, off: 500 },
      );
    }),
  );

  test.effect("is not met in a currency without a sum", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.addCustomer();
      yield* addPromotion({ minimum: { [CurrencyCode.make("JPY")]: Amount.make(10) } });
      World.isWith(yield* quoted(id, { products: [World.cartProduct(product)] }), wrong("promotion_not_valid"));
    }),
  );

  test.effect("is another product, which can also be there already", () =>
    Effect.gen(function* () {
      const hosting = yield* World.addProduct({ prices: { monthly: 1000 } });
      const other = yield* World.addProduct({ prices: { monthly: 3000 } });
      const { id } = yield* World.addCustomer();
      const promotionId = yield* addPromotion({ products: [hosting], needs: [other] });
      const one = { products: [World.cartProduct(hosting)] };
      World.isWith(yield* quoted(id, one), { total: 1000, ...wrong("promotion_needs_product", "Plan 2") });
      const both = { products: [World.cartProduct(hosting), World.cartProduct(other)] };
      World.isWith(yield* quoted(id, both), { total: 3500, off: 500 });
      yield* World.running(id, other);
      World.isWith(yield* quoted(id, one), { rule: "promotion_needs_product" });
      const { id: _, standing: __, uses: ___, ...before } = yield* inquiry(Promotions.view(promotionId));
      assert.deepStrictEqual(before.needs, [other]);
      yield* operation(Promotions.edit(promotionId, { ...before, needsPresent: true }));
      World.isWith(yield* quoted(id, one), { total: 500, off: 500 });
      // All accounts of a person are those of one customer.
      const { id: ownerId } = yield* World.ownerOf(id);
      const { id: second } = yield* World.addCustomer("Ada", { ownerId });
      World.isWith(yield* quoted(second, one), { total: 500 });
      const { id: stranger } = yield* World.addCustomer("Grace");
      World.isWith(yield* quoted(stranger, one), { rule: "promotion_needs_product" });
    }),
  );
});
