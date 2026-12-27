/** Where somebody is taken to be who orders for the first time. */
import { assert, it } from "@effect/vitest";
import { Array } from "effect";

import { countryOf } from "#customer/pages/store/Priced";
import { CountryCode } from "#domain/Text";

import { reader } from "../support/reader.ts";

const [de, gb] = [CountryCode.make("DE"), CountryCode.make("GB")];

/** The country with which the form of the checkout begins, and by which the cart is priced. */
const assumed = (region: CountryCode | null, country: CountryCode | null) =>
  countryOf({ site: { ...reader.site, companyCountry: de }, reading: { ...reader.reading, region, country } });

it("is where the prices of the store assume them, and no other country is proposed", () => {
  assert.deepStrictEqual(
    Array.map([de, gb, null], (region) => assumed(region, null)),
    [de, null, null],
  );
  // Whoever has chosen one for the prices is not asked again.
  assert.strictEqual(assumed(de, gb), gb);
});
