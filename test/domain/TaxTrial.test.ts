import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { Amount } from "#domain/Amount";
import { Rate } from "#domain/Rate";
import { taxesOf } from "#domain/Tax";
import { taxation, type TaxRule } from "#domain/TaxRules";
import { buyers, paid } from "#domain/TaxTrial";
import { CountryCode } from "#domain/Text";

const [germany, france, japan] = [CountryCode.make("DE"), CountryCode.make("FR"), CountryCode.make("JP")];

const rule = (country: CountryCode, rate: number): TaxRule => ({
  divided: false,
  asked: false,
  follows: null,
  taxClassId: null,
  level: 1,
  name: { en: "VAT" },
  country,
  area: null,
  rate: Rate.make(rate),
});

const taxes = taxation(
  [rule(germany, 19_000), rule(france, 20_000)],
  {
    companyAddress: { country: germany, area: "" },
    sellsInUnion: true,
    taxCompound: false,
    taxes: true,
    taxInclusive: true,
    taxPerLine: false,
  },
  { en: "Reverse charge" },
  [],
);

describe("A trial of the taxes", () => {
  it("says what each kind of customer pays for the same price", () => {
    const all = buyers(germany, [germany, france, japan]);
    assert.deepStrictEqual(
      Array.map(all, (buyer) => {
        const { policy, totals } = paid(taxes, buyer, Amount.make(1200), null);
        return [buyer.country, buyer.kind, policy.tax1.name.en, totals.subtotal, taxesOf(totals), totals.total];
      }),
      [
        [germany, "person", "VAT", 1008, 192, 1200],
        [france, "person", "VAT", 1000, 200, 1200],
        [france, "checked", "Reverse charge", 1008, 0, 1008],
        [france, "unchecked", "VAT", 1000, 200, 1200],
        [japan, "person", undefined, 1008, 0, 1008],
      ],
    );
  });
});
