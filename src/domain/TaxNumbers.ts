/**
 * The numbers under which a company pays taxes in other countries than its own, and which of them a document names. A
 * company that charges the tax of a country where it is not registered declares it at the one-stop shop of the European Union.
 */
import { Array, Option, Schema, Struct } from "effect";

import { memberStates, union } from "./EuropeanUnion.ts";
import type { Party } from "./Party.ts";
import { expects } from "./Problem.ts";
import type { Settings } from "./Settings.ts";
import { isWhole, prefixOf, read } from "./TaxId.ts";
import { CountryCode, Line } from "./Text.ts";

export const TaxNumber = Schema.Struct({
  /** The European Union for the number that its one-stop shop gives to a company from elsewhere. */
  country: CountryCode,
  number: Line.check(
    // A company from abroad can have a number of another kind than those at home, such as an ARN in Australia.
    Schema.makeFilter((number) => isWhole(number, null), expects("vat_number")),
  ),
});
export type TaxNumber = typeof TaxNumber.Type;

/** At most one for each country. */
export const TaxNumbers = Schema.Array(TaxNumber).check(
  Schema.isMaxLength(50),
  Schema.makeFilter((numbers) => {
    const countries = Array.map(numbers, Struct.get("country"));
    return Array.dedupe(countries).length === countries.length;
  }, expects("unique")),
);
export type TaxNumbers = typeof TaxNumbers.Type;

const isMember = (country: CountryCode | null): boolean => country !== null && Array.contains(memberStates, country);

/** The number that a document of a company names which charges the tax of a country, or no tax at all. */
export const taxNumberFor = (
  { companyAddress, companyTaxId, taxNumbers }: Pick<Settings, "companyAddress" | "companyTaxId" | "taxNumbers">,
  taxedIn: CountryCode | null,
): string => {
  const home = companyAddress?.country ?? null;
  if (taxedIn === null || taxedIn === home) return companyTaxId;
  const of = (country: CountryCode) => Array.findFirst(taxNumbers, (each) => each.country === country);
  return of(taxedIn).pipe(
    Option.orElse(() => (isMember(taxedIn) && !isMember(home) ? of(union) : Option.none())),
    Option.match({ onNone: () => companyTaxId, onSome: Struct.get("number") }),
  );
};

/**
 * Whether the tax of a country goes there by way of the one-stop shop, as far as a document tells: its seller names no
 * number of that country, and either is in another member state or has the number that the shop gives to others.
 */
export const isThroughShop = (
  { country, taxId }: Pick<Party, "country" | "taxId">,
  taxedIn: CountryCode | null,
): boolean =>
  taxedIn !== null &&
  taxedIn !== country &&
  isMember(taxedIn) &&
  !Option.exists(read(taxId, country), ({ prefix }) => prefix === prefixOf(taxedIn)) &&
  (isMember(country) || /^EU/iu.test(taxId));
