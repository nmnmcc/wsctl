/** The numbers by which Romania knows companies and people. */
import type { InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { Array, Number, pipe, String } from "effect";

/** What a sum of the digits, each times its weight, leaves when divided by eleven. */
const restOf = (digits: string, weights: ReadonlyArray<number>): number =>
  Number.sumAll(Array.map(weights, (weight, at) => weight * Number.Number(digits[at]))) % 11;

const ofCompanies = [7, 5, 3, 2, 1, 7, 5, 3, 2];
const ofPeople = [2, 7, 9, 1, 4, 6, 3, 5, 8, 2, 7, 9];

/** Whether digits are a CUI, the number of a company. It has two to ten digits, and the last one checks the others. */
export const isCui = (digits: string): boolean =>
  /^[1-9]\d{1,9}$/u.test(digits) &&
  pipe(
    String.padStart(10, "0")(digits),
    (whole) => ((restOf(whole, ofCompanies) * 10) % 11) % 10 === Number.Number(whole[9]),
  );

/** Whether digits are a CNP, the number of a person. The last of its thirteen digits checks the others. */
export const isCnp = (digits: string): boolean =>
  /^[1-9]\d{12}$/u.test(digits) &&
  pipe(restOf(digits, ofPeople), (rest) => (rest === 10 ? 1 : rest) === Number.Number(digits[12]));

/** A number as it was entered, without what people write between its digits. */
const plain = (taxId: string): string => pipe(taxId, String.toUpperCase, String.replace(/[^\dA-Z]/gu, ""));

/** Who is registered for VAT has the prefix. */
const isPrefixed = (number: string): boolean => /^RO\d/u.test(number);

/** A number without the prefix. */
export const cuiIn = (taxId: string): string => pipe(taxId, plain, String.replace(/^RO/u, ""));

export const isRegistered = (taxId: string): boolean => isPrefixed(plain(taxId));

/** Who buys, by what the law on RO e-Factura makes of them. */
export type Identity =
  | { readonly _tag: "Company"; readonly cui: string; readonly isRegistered: boolean }
  /** With their CNP if they have given it, and else with the zeros that the law wants in its place. */
  | { readonly _tag: "Person"; readonly code: string }
  /** Nobody of whom Romania knows. */
  | { readonly _tag: "Stranger" }
  /** A company that has to have a CUI, and has given none that is one. */
  | { readonly _tag: "Unnumbered" };

const nobody = "0000000000000";

export const identityOf = ({
  address: { country },
  isCompany,
  taxId,
}: Pick<InvoiceSystem.Document["buyer"], "address" | "isCompany" | "taxId">): Identity => {
  const number = plain(taxId);
  const cui = cuiIn(taxId);
  const isHere = country === "RO";
  // Elsewhere a number of another kind can begin with the same letters, so only a right one counts.
  if (isCui(cui) && (isHere || isPrefixed(number))) return { _tag: "Company", cui, isRegistered: isPrefixed(number) };
  if (!isHere) return { _tag: "Stranger" };
  if (isCnp(number)) return { _tag: "Person", code: number };
  return isCompany || isPrefixed(number) ? { _tag: "Unnumbered" } : { _tag: "Person", code: nobody };
};
