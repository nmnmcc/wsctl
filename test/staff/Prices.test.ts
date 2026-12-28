/** Prices in other currencies that follow those in the default one. */
import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { CurrencyCode } from "#domain/Text";
import { madeByRates } from "#staff/pages/catalog/PriceFields";

const currency = (code: string, rate: number, decimals = 2) => ({
  code: CurrencyCode.make(code),
  decimals,
  rate,
  isDefault: rate === 1,
});
const [eur, usd, jpy] = [currency("EUR", 1), currency("USD", 1.1), currency("JPY", 170, 0)];
const price = (code: string, cycle: "annually" | "monthly", amount: number, isFixed?: true) => ({
  currency: CurrencyCode.make(code),
  cycle,
  price: amount,
  setupFee: 0,
  ...(isFixed === undefined ? {} : { isFixed }),
});
const said = (prices: ReadonlyArray<ReturnType<typeof price>>) =>
  Array.map(prices, ({ currency: code, cycle, isFixed = false, price: amount }) => [code, cycle, amount, isFixed]);

describe("Prices that follow the exchange rates", () => {
  it("are made from those in the default currency, and all others are written by hand", () => {
    const prices = [
      price("EUR", "monthly", 1000),
      price("EUR", "annually", 10_000),
      price("USD", "monthly", 5),
      price("JPY", "monthly", 999),
    ];
    assert.deepStrictEqual(said(madeByRates(prices, eur, [usd])), [
      ["EUR", "monthly", 1000, false],
      ["EUR", "annually", 10_000, false],
      ["JPY", "monthly", 999, true],
      ["USD", "monthly", 1100, false],
      ["USD", "annually", 11_000, false],
    ]);
    assert.deepStrictEqual(said(madeByRates(prices, eur, [usd, jpy])).slice(-2), [
      ["JPY", "monthly", 1700, false],
      ["JPY", "annually", 17_000, false],
    ]);
  });

  it("stay as they are where the default currency has none, and wait for a price that is not written yet", () => {
    const prices = [price("EUR", "monthly", Number.NaN), price("USD", "annually", 700)];
    assert.deepStrictEqual(said(madeByRates(prices, eur, [usd])), [
      ["EUR", "monthly", Number.NaN, false],
      ["USD", "monthly", Number.NaN, false],
      ["USD", "annually", 700, false],
    ]);
  });
});
