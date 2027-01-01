/** The numbers under which tax authorities know companies, and what those say about them. */
import { Array, Option, Schema, String } from "effect";

import { Address } from "./Address.ts";
import { TaxIdCheckId } from "./Ids.ts";
import { AuthorityName } from "./Modules.ts";
import { isKnown, isOther, readNational } from "./NationalTaxIds.ts";
import { inParts } from "./Page.ts";
import { expects, fitting } from "./Problem.ts";
import { CountryCode, OptionalLine } from "./Text.ts";

/** A number of which is known where it was given out. */
export interface VatNumber {
  /**
   * The whole number, without the spaces and signs that people write into it. It begins with the place where it was given
   * out, also where people leave that out, so that it says by itself whose number it is.
   */
  readonly text: string;
  /** That place: as the numbers of Europe begin, and elsewhere the code of the country. */
  readonly prefix: string;
  /** What else there is of the number. */
  readonly digits: string;
  readonly country: CountryCode;
}

const prefixes = String.split(" ")(
  "AT BE BG CY CZ DE DK EE EL ES FI FR GB HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK XI",
);
const form = new RegExp(`^(${Array.join(prefixes, "|")})([\\dA-Z+*]{2,12})$`, "u");

/** Greece and Northern Ireland have prefixes that are not the code of a country. */
const countries: Readonly<Record<string, string>> = { EL: "GR", XI: "GB" };

/** With what the numbers of a country begin. Those of Northern Ireland are for goods only. */
export const prefixOf = (country: CountryCode): string => (country === "GR" ? "EL" : country);

const isEuropean = (country: string): boolean => Array.contains(prefixes, prefixOf(CountryCode.make(country)));

/** Whether companies of a country have numbers that can be read here. */
export const isNumbered = (country: CountryCode): boolean => isEuropean(country) || isKnown(country);

/**
 * Whether a company there owes the tax itself on what it buys abroad, once its number is confirmed. Switzerland has a
 * seller who is registered there charge its tax to companies as well, and in Brazil nobody from abroad charges any.
 */
export const owesItself = (country: CountryCode): boolean =>
  isNumbered(country) && !Array.contains(["BR", "CH"], country);

export const bare = (taxId: string): string => String.replace(/[^\dA-Z+*]/gu, "")(String.toUpperCase(taxId));

/**
 * Reads what somebody in a country entered as their tax number. A number of Europe begins with the place where it was
 * given out. Others are written without it at home, so only the address says what they are.
 */
export const read = (taxId: string, home: string | null): Option.Option<VatNumber> => {
  const entered = bare(taxId);
  if (home !== null && isOther(entered, home)) return Option.none();
  return Option.orElse(
    Option.map(readNational(entered, home), ({ country, ...number }) => ({
      ...number,
      prefix: country,
      country: CountryCode.make(country),
    })),
    () =>
      Option.map(String.match(form)(entered), ([, prefix = "", digits = ""]) => ({
        text: entered,
        prefix,
        digits,
        country: CountryCode.make(countries[prefix] ?? prefix),
      })),
  );
};

/** What follows the prefix in the whole numbers of each place, as the authorities of Europe describe it. */
const wholes: Readonly<Record<string, string>> = {
  AT: "U\\d{8}",
  BE: "[01]\\d{9}",
  BG: "\\d{9,10}",
  CY: "\\d{8}[A-Z]",
  CZ: "\\d{8,10}",
  DE: "\\d{9}",
  DK: "\\d{8}",
  EE: "\\d{9}",
  EL: "\\d{9}",
  ES: "[\\dA-Z]\\d{7}[\\dA-Z]",
  FI: "\\d{8}",
  FR: "[\\dA-Z]{2}\\d{9}",
  GB: "(?:\\d{9}|\\d{12}|(?:GD|HA)\\d{3})",
  HR: "\\d{11}",
  HU: "\\d{8}",
  IE: "\\d[\\dA-Z+*]\\d{5}[A-Z]{1,2}",
  IT: "\\d{11}",
  LT: "(?:\\d{9}|\\d{12})",
  LU: "\\d{8}",
  LV: "\\d{11}",
  MT: "\\d{8}",
  NL: "[\\dA-Z+*]{12}",
  PL: "\\d{10}",
  PT: "\\d{9}",
  RO: "\\d{2,10}",
  SE: "\\d{12}",
  SI: "\\d{8}",
  SK: "\\d{10}",
  XI: "(?:\\d{9}|\\d{12}|(?:GD|HA)\\d{3})",
};

/**
 * Whether a number is a whole one, if it begins as one of Europe does, or is that of somebody in a country whose numbers
 * are known: Australia, Brazil, India, New Zealand, Norway and Switzerland. What else a company pays its taxes under
 * looks different everywhere, and nobody can say whether that is right.
 *
 * **Example** (A number that was cut off, and one with a wrong digit)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { isWhole } from "#domain/TaxId";
 *
 * deepStrictEqual(isWhole("DE 123 456 789", "DE"), true);
 * deepStrictEqual(isWhole("DE12", "DE"), false);
 * deepStrictEqual(isWhole("51 824 753 556", "AU"), true);
 * deepStrictEqual(isWhole("51 824 753 557", "AU"), false);
 * deepStrictEqual(isWhole("12/345/67890", null), true);
 * ```
 */
export const isWhole = (taxId: string, home: string | null): boolean =>
  Option.match(read(taxId, home), {
    onNone: () => home === null || taxId === "" || !isKnown(home) || isOther(bare(taxId), home),
    onSome: ({ digits, prefix }) => new RegExp(`^${wholes[prefix] ?? ".*"}$`, "u").test(digits),
  });

/**
 * The rule for the number of somebody at an address. Only a country whose companies have such numbers says that one which
 * begins like them is one: elsewhere, a number of another kind may begin with the same letters.
 */
export const fitsAddress = fitting(
  "taxId",
  "vat_number",
  ({
    address,
    taxId = "",
  }: {
    readonly address?: { readonly country: CountryCode } | null | undefined;
    readonly taxId?: string | undefined;
  }) => address == null || !isNumbered(address.country) || isWhole(taxId, address.country),
);

/** The number under which the company pays taxes, which stands on every invoice. */
export const OwnTaxId = OptionalLine.check(Schema.makeFilter((taxId) => isWhole(taxId, null), expects("vat_number")));

/** The number of a customer, and the one that an authority has confirmed last. */
export interface Confirmable {
  /** Where they are. */
  readonly address: { readonly country: CountryCode } | null;
  readonly taxId: string;
  readonly confirmedTaxId: string | null;
}

/** The number of a customer if it is confirmed. One that was changed since is not. */
export const confirmed = ({ address, confirmedTaxId, taxId }: Confirmable): Option.Option<VatNumber> =>
  Option.filter(read(taxId, address?.country ?? null), ({ text }) => text === confirmedTaxId);

/**
 * What is known about a number:
 *
 * - `awaited`: the authority has not answered yet.
 * - `confirmed`: it is valid.
 * - `unknown`: the authority does not know it.
 */
export const TaxIdState = Schema.Literals(["awaited", "confirmed", "unknown"]);
export type TaxIdState = typeof TaxIdState.Type;

/** What is known of the number of somebody who has no account yet. */
export const FoundTaxId = Schema.Struct({
  /** Taxes are charged unless it is confirmed. */
  state: TaxIdState,
  /** Whose it is, if the authority tells that. */
  name: Schema.String,
  /** The same of the address, as far as it can be read as one of its country. */
  address: Schema.NullOr(Address),
});

/** The same for staff, with the number as authorities write it: without spaces, and in capitals. */
export const RegisteredTaxId = Schema.Struct({ number: Schema.String, ...FoundTaxId.fields });

/** What came of asking an authority, which is kept as evidence. */
export const TaxIdCheck = Schema.Struct({
  id: TaxIdCheckId,
  number: Schema.String,
  authority: AuthorityName,
  /** Nothing if the authority did not answer. That is kept once a day at most, and says nothing of the number. */
  isValid: Schema.NullOr(Schema.Boolean),
  /** The name and the address that belong to the number, if the authority tells them. */
  name: Schema.String,
  address: Schema.String,
  /** Proves to the authority that it was asked. It gives one only to someone whose own number it knows. */
  reference: Schema.String,
  checkedAt: Schema.DateTimeUtc,
});
export type TaxIdCheck = typeof TaxIdCheck.Type;

export const TaxIdCheckFilter = Schema.Struct(inParts(TaxIdCheckId));
