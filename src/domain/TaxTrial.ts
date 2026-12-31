/** What different kinds of customers would pay for something, by the tax rules that there are. */
import { Array } from "effect";

import type * as Amount from "./Amount.ts";
import { charged } from "./Discount.ts";
import type { TaxClassId } from "./Ids.ts";
import * as Rate from "./Rate.ts";
import { compute, type Policy, type Taxable, type Totals } from "./Tax.ts";
import { isNumbered } from "./TaxId.ts";
import type { Taxation } from "./TaxRules.ts";
import type { CountryCode } from "./Text.ts";

/**
 * Who buys: a person, a company whose tax number is confirmed, or one with a number that nobody has checked. At home a
 * company pays what a person does, and so does one whose number no authority knows.
 */
export type BuyerKind = "checked" | "person" | "unchecked";

export interface Buyer {
  readonly country: CountryCode;
  readonly kind: BuyerKind;
}

/** The kinds of customers in some countries that can pay something different. */
export const buyers = (home: CountryCode, countries: ReadonlyArray<CountryCode>): ReadonlyArray<Buyer> =>
  Array.flatMap(countries, (country) => {
    const kinds: ReadonlyArray<BuyerKind> =
      country !== home && isNumbered(country) ? ["person", "checked", "unchecked"] : ["person"];
    return Array.map(kinds, (kind) => ({ country, kind }));
  });

/** What somebody in a place pays for something of a class with a price in the list, and by which taxes. */
export const paid = (
  { ofCompanyAbroad, policyFor, reliefFor }: Taxation,
  { area = "", country, kind }: Buyer & { readonly area?: string },
  price: Amount.Amount,
  taxClassId: TaxClassId | null,
): { readonly policy: Policy; readonly totals: Totals } => {
  const policy =
    kind === "checked"
      ? ofCompanyAbroad
      : policyFor({ address: { area, country }, taxExempt: false, taxId: "", confirmedTaxId: null, localRates: null });
  const what: Taxable = { taxable: true, taxClassId };
  const amount = charged(price, { discount: Rate.zero, relief: reliefFor(policy) }, what);
  return { policy, totals: compute(policy, [{ ...what, amount }]) };
};
