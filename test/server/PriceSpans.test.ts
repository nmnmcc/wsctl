/** What products have cost, and what the store says of it once they are cheaper. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, HashMap, Ref, Struct } from "effect";

import { Amount, Price, zero } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { ProductId } from "#domain/Ids";
import type { ProductEdit } from "#domain/Products";
import { CurrencyCode, Slug } from "#domain/Text";
import * as Currencies from "#server/Currencies";
import { inquiry, Office, operation } from "#server/Operation";
import * as PriceSpans from "#server/PriceSpans";
import * as ProductPreview from "#server/ProductPreview";
import * as Products from "#server/Products";
import * as Store from "#server/Store";

import * as World from "../support/world.ts";

const eur = CurrencyCode.make("EUR");
const jpy = CurrencyCode.make("JPY");

const change = (id: ProductId, by: Partial<ProductEdit>) =>
  operation(Effect.flatMap(Products.view(id), (product) => Products.edit(id, { ...product, ...by })));

const costs = (price: number, currency = World.usd) => ({
  payment: {
    _tag: "Recurring" as const,
    prices: [{ currency, cycle: "monthly" as const, price: Price.make(price), setupFee: zero }],
    billingDay: null,
    chargeNextDays: 0,
    periods: null,
    renewAhead: null,
  },
});
const until = (day: string) => ({ reducedUntil: CalendarDate.make(day) });

/** What the store says that the product costs by the month, and what it cost before. */
const shown = (currency = World.usd) =>
  Effect.map(
    inquiry(Store.product(Slug.make("plan-1"), { currency, language: "en", customerId: null })),
    ({ offers }) => Array.map(offers, ({ before, price }): ReadonlyArray<number | null> => [before, price]),
  );

const history = (id: ProductId) =>
  Effect.map(inquiry(PriceSpans.list(id, { limit: 50 })), ({ entries }) =>
    Array.map(entries, ({ price, since, until: end }) => ({
      costs: price.amount,
      since: DateTime.formatIsoDateUtc(since),
      until: end === null ? null : DateTime.formatIsoDateUtc(end),
    })),
  );

layer(World.layer, { buildPerTest: true })("What a product cost before", (test) => {
  test.effect("is the lowest price of the 30 days before it became cheaper, and only as long as staff say", () =>
    Effect.gen(function* () {
      const id = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.setDay("2025-02-20");
      yield* change(id, costs(1200));
      yield* World.setDay("2025-03-10");
      yield* change(id, { ...costs(900), ...until("2025-03-31") });
      assert.deepStrictEqual(yield* shown(), [[1000, 900]], "a price raised shortly before counts for nothing");

      yield* World.setDay("2025-03-31");
      assert.deepStrictEqual(yield* shown(), [[1000, 900]]);
      yield* World.setDay("2025-04-01");
      assert.deepStrictEqual(yield* shown(), [[null, 900]]);

      assert.deepStrictEqual<unknown>(yield* history(id), [
        { costs: 900, since: "2025-03-10", until: null },
        { costs: 1200, since: "2025-02-20", until: "2025-03-10" },
        { costs: 1000, since: "2025-01-15", until: "2025-02-20" },
      ]);
    }),
  );

  test.effect("is nothing where it is not cheaper, or nobody says until when", () =>
    Effect.gen(function* () {
      const id = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.setDay("2025-03-01");
      yield* change(id, costs(900));
      assert.deepStrictEqual(yield* shown(), [[null, 900]]);
      yield* change(id, until("2025-03-31"));
      assert.deepStrictEqual(yield* shown(), [[1000, 900]]);
      yield* World.setDay("2025-03-02");
      yield* change(id, costs(1100));
      assert.deepStrictEqual(yield* shown(), [[null, 1100]]);
    }),
  );

  test.effect("does not count what nobody could buy", () =>
    Effect.gen(function* () {
      const id = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.setDay("2025-02-01");
      yield* operation(Office.use(({ today }) => Products.retire(id, { on: today, replacementId: null })));
      yield* change(id, costs(5000));
      yield* change(id, costs(1000));
      assert.deepStrictEqual(Array.map(yield* history(id), Struct.get("costs")), [Amount.make(1000)]);
      yield* World.setDay("2025-02-10");
      yield* operation(Products.setStatus(id, "listed"));
      yield* change(id, { ...costs(800), ...until("2025-03-31") });
      assert.deepStrictEqual(yield* shown(), [[1000, 800]], "what held at the same moment did not last");
    }),
  );

  test.effect("is that of the default currency's reduction where prices follow the exchange rates", () =>
    Effect.gen(function* () {
      yield* World.setRules({ pricesFollowRates: true });
      const rated = (yen: number) =>
        World.Outside.use(({ exchangeRates }) =>
          Ref.set(exchangeRates, HashMap.make([eur, 1], [World.usd, 1], [jpy, yen], [CurrencyCode.make("GBP"), 0.8])),
        ).pipe(Effect.andThen(Currencies.lookUp), Effect.andThen(operation(Currencies.takeRates)));
      yield* rated(100);
      const id = yield* World.addProduct({ prices: { monthly: 1000 } });
      const withYen = (price: number) => ({
        payment: {
          ...costs(price).payment,
          prices: [...costs(price).payment.prices, ...costs(price, jpy).payment.prices],
        },
      });
      yield* change(id, withYen(1000));
      yield* World.setDay("2025-02-01");
      yield* change(id, { ...withYen(800), ...until("2025-03-31") });
      assert.deepStrictEqual(yield* shown(jpy), [[1000, 800]]);

      // A yen is worth less the day after, which makes nothing cheaper.
      yield* World.setDay("2025-02-02");
      yield* rated(110);
      assert.deepStrictEqual(yield* shown(jpy), [[1000, 880]]);
      assert.deepStrictEqual(yield* shown(), [[1000, 800]]);
    }),
  );

  test.effect("is shown to staff before a new price is published, and not to customers", () =>
    Effect.gen(function* () {
      const id = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.setDay("2025-02-01");
      yield* operation(Products.draft(id, { ...costs(700), ...until("2025-03-31") }));
      assert.deepStrictEqual(yield* shown(), [[null, 1000]]);
      const { group } = yield* inquiry(ProductPreview.view(id, { language: "en" }));
      const offers = Array.flatMap(group.products, Struct.get("offers"));
      assert.deepStrictEqual(Array.map(offers, Struct.pick(["before", "price"])), [
        { before: Amount.make(1000), price: Amount.make(700) },
      ]);
      yield* operation(Products.publish(id, { parts: ["payment", "reducedUntil"], at: null }));
      assert.deepStrictEqual(yield* shown(), [[1000, 700]]);
    }),
  );
});
