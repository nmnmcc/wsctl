/** What is added to a cart or taken off it, divided among the things in it. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Number, Schema } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Adjustment } from "#domain/Decisions";
import { TaxClassId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import { catalogs } from "#localization/Catalogs";
import { type Place, shared } from "#server/CartPricing";

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }));

const Costs = Schema.Array(between(0, 1_000_000)).check(Schema.isMinLength(1), Schema.isMaxLength(12));
/** How much is added at most, and the thousandths of what is there that are taken off. */
const Rules = Schema.Array(Schema.Struct({ added: between(0, 100_000), off: between(0, 1000) })).check(
  Schema.isMaxLength(4),
);

const books = TaxClassId.make("01942c3c-5a00-7000-8000-000000000007");
const day = CalendarDate.make("2025-01-15");
const placeOf = (cost: number, index: number): Place => ({
  name: `${index}`,
  amount: Amount.Amount.make(cost),
  taxable: index % 2 === 0,
  taxClassId: index === 0 ? books : null,
  period: { start: day, end: day },
});

const own = { messages: catalogs.en, translate: ({ en }: { readonly en?: string }) => en ?? "" };

const adjusting = (amount: number): Adjustment => ({
  by: ModuleName.make("house"),
  reason: { en: "As agreed" },
  amount: Amount.Amount.make(amount),
});

/** What some rules come to one after the other, of which none takes off more than there is. */
const adjustmentsOf = (whole: number, rules: typeof Rules.Type) =>
  Array.reduce(rules, { sum: whole, all: Array.empty<Adjustment>() }, ({ all, sum }, { added, off }) => {
    const amount = added - Math.floor((sum * off) / 1000);
    return { sum: sum + amount, all: [...all, adjusting(amount)] };
  }).all;

const amountOf = ({ amount }: { readonly amount: number }) => amount;

describe("The shares of what a plugin adds to a cart", () => {
  it.effect.prop(
    "come to exactly that, and leave nothing at less than nothing",
    [Costs, Rules],
    ([costs, rules]) =>
      Effect.sync(() => {
        const adjustments = adjustmentsOf(Number.sumAll(costs), rules);
        const shares = shared(adjustments, Array.map(costs, placeOf), own);
        assert.lengthOf(shares, costs.length);
        const amounts = Array.map(shares, (some) => Number.sumAll(Array.map(some, amountOf)));
        assert.strictEqual(Number.sumAll(amounts), Number.sumAll(Array.map(adjustments, amountOf)));
        assert.isTrue(Array.every(Array.zip(costs, amounts), ([cost, share]) => cost + share >= 0));
      }),
    { arbitrary: { runs: 1000 } },
  );

  it.effect("are taxed as what they are for, and nothing is said of a share of nothing", () =>
    Effect.sync(() => {
      const shares = shared([adjusting(-101)], Array.map([1000, 0, 1000], placeOf), own);
      assert.deepStrictEqual(
        Array.map(
          shares,
          Array.map(({ amount, taxable, taxClassId }) => ({ amount: Number.sum(amount, 0), taxable, taxClassId })),
        ),
        [[{ amount: -51, taxable: true, taxClassId: books }], [], [{ amount: -50, taxable: true, taxClassId: null }]],
      );
    }),
  );

  it.effect("are equal where everything costs nothing", () =>
    Effect.sync(() => {
      const shares = shared([adjusting(100)], Array.map([0, 0, 0], placeOf), own);
      assert.deepStrictEqual(Array.map(Array.flatten(shares), amountOf), [34, 33, 33]);
    }),
  );
});
