/**
 * The numbers under which companies outside of Europe pay their taxes, as far as somebody can tell a whole one from a
 * mistyped one: each has digits that follow from the others.
 */
import { Array, Number, Option, pipe, Record, String } from "effect";

interface Kind {
  /** What stands before the number if it is to say from which country it is. */
  readonly start: string;
  /** What stands after it then. */
  readonly end?: string;
  /** How people write it, without spaces and signs: the number, and what they write around it. */
  readonly form: RegExp;
  readonly fits: (number: string) => boolean;
  /** Another number that companies there are known by. It says nothing of whether they pay this tax. */
  readonly other?: RegExp;
}

/** The sum of characters, each so many times as its weight says. */
const weighed = (text: string, weights: ReadonlyArray<number>, valueOf: (character: string) => number): number =>
  Number.sumAll(Array.zipWith(Array.fromIterable(text), weights, (character, weight) => valueOf(character) * weight));

const digit = (character: string): number => globalThis.Number.parseInt(character, 36);

/** In Brazil letters count what they do in ASCII, less what a zero does. */
const inBrazil = (character: string): number => digit(character) + (/[A-Z]/u.test(character) ? 7 : 0);

/** What is missing of a sum to one that 11 divides, which is 10 for some. */
const upToEleven = (sum: number): number => (11 - (sum % 11)) % 11;

/** A number whose last digit is what is missing of the sum of the others. Where that is 10, nobody has the number. */
const byEleven =
  (weights: ReadonlyArray<number>) =>
  (number: string): boolean =>
    upToEleven(weighed(String.slice(0, -1)(number), weights, digit)) === digit(String.slice(-1)(number));

/** A number of Brazil, which ends with two digits: the second follows from all before it, the first included. */
const isBrazilian = (weights: ReadonlyArray<number>) => (number: string) => {
  const first = Array.drop(weights, 1);
  const ending = Array.reduce([first, weights], String.slice(0, -2)(number), (sofar, each) => {
    const missing = upToEleven(weighed(sofar, each, inBrazil));
    return `${sofar}${missing === 10 ? 0 : missing}`;
  });
  return ending === number && !/^(.)\1*$/u.test(number);
};

const isPerson = isBrazilian([11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
const isCompany = isBrazilian([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);

const newZealand = [3, 2, 7, 6, 5, 4, 3, 2];
const newZealandAgain = [7, 4, 3, 2, 5, 2, 7, 6];

/** Where the first weights leave 10, the others count. */
const isOfNewZealand = (number: string): boolean => {
  const padded = String.padStart(9, "0")(number);
  const missing = upToEleven(weighed(String.slice(0, 8)(padded), newZealand, digit));
  return byEleven(missing === 10 ? newZealandAgain : newZealand)(padded);
};

const isAustralian = (number: string): boolean =>
  // The first digit counts one less than it is.
  (weighed(number, [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19], digit) - 10) % 89 === 0;

/** Every second character counts twice, and a product of two digits to the base of 36 as their sum. */
const isIndian = (number: string): boolean => {
  const sum = Number.sumAll(
    Array.map(Array.fromIterable(String.slice(0, -1)(number)), (character, at) => {
      const product = digit(character) * (at % 2 === 0 ? 1 : 2);
      return Math.floor(product / 36) + (product % 36);
    }),
  );
  return (36 - (sum % 36)) % 36 === digit(String.slice(-1)(number));
};

const kinds: Readonly<Record<string, Kind>> = {
  AU: { start: "AU", form: /^(?:AU|ABN)?(\d{11})$/u, fits: isAustralian },
  // For a company since 2026 with letters as well.
  BR: {
    start: "BR",
    form: /^(?:BR|CNPJ|CPF)?([\dA-Z]{12}\d{2}|\d{11})$/u,
    fits: (number) => (number.length === 11 ? isPerson(number) : isCompany(number)),
  },
  CH: { start: "CHE", form: /^CHE(\d{9})(?:MWST|TVA|IVA|VAT)?$/u, fits: byEleven([5, 4, 3, 2, 7, 6, 5, 4]) },
  // The PAN is that of whoever is not registered for the tax.
  IN: { start: "IN", form: /^(?:IN|GSTIN)?(\d{2}[\dA-Z]{13})$/u, fits: isIndian, other: /^[A-Z]{5}\d{4}[A-Z]$/u },
  NO: { start: "NO", end: "MVA", form: /^(?:NO)?(\d{9})(?:MVA)?$/u, fits: byEleven([3, 2, 7, 6, 5, 4, 3, 2]) },
  NZ: { start: "NZ", form: /^(?:NZ|GST|IRD)?(\d{8,9})$/u, fits: isOfNewZealand, other: /^(?:NZBN)?94\d{11}$/u },
};

/** Whether the numbers of a country are known here. */
export const isKnown = (country: string): boolean => Record.has(kinds, country);

/** Whether what was entered, without its spaces and signs, is another number of companies in a country. */
export const isOther = (entered: string, country: string): boolean =>
  Option.exists(Record.get(kinds, country), ({ other }) => other !== undefined && other.test(entered));

/** A number of one of these countries. */
export interface NationalNumber {
  readonly country: string;
  readonly digits: string;
  /** The number so that it says by itself from where it is. */
  readonly text: string;
}

/**
 * Reads what was entered, without its spaces and signs. Whoever is in one of the countries writes its numbers as people
 * do there. From elsewhere one is known by what it begins with.
 */
export const readNational = (entered: string, home: string | null): Option.Option<NationalNumber> =>
  pipe(
    Record.toEntries(kinds),
    Array.filter(([country, { start }]) => country === home || String.startsWith(start)(entered)),
    Array.findFirst(([country, { end = "", fits, form, start }]) =>
      String.match(form)(entered).pipe(
        Option.flatMap((found) => Option.fromNullishOr(found[1])),
        Option.filter(fits),
        Option.map((digits): NationalNumber => ({ country, digits, text: `${start}${digits}${end}` })),
      ),
    ),
  );
