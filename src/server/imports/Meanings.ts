/**
 * What people and programs write in ways of their own, as far as it can mean one thing only: a word with other capitals,
 * spaces or hyphens, a few words that say the same, and countries and languages by their names. Nothing else is guessed.
 * The plan of an import has the first say, and says the rest.
 */
import { Array, Function, Match, Option, pipe, Record, Result, Schema, String } from "effect";

import { choiceIn, columnsOf, type ImportFile } from "#domain/Imports";
import { endonyms, Language } from "#domain/Language";

import { countries } from "../Places.ts";

/** What of a text says what it means. */
const bare = (text: string): string => pipe(text, String.toLowerCase, String.replaceAll(/[^\p{L}\p{M}\p{N}]/gu, ""));

/** Other words for some that a column knows. */
const alsoWords: Readonly<Record<string, ReadonlyArray<string>>> = {
  free: ["Free account"],
  onetime: ["Once"],
  semiannually: ["Semiannual", "Half-yearly"],
  annually: ["Annual", "Yearly"],
  biennially: ["Biennial"],
  triennially: ["Triennial"],
  cancelled: ["Canceled"],
  customer: ["Client"],
  "pt-BR": ["Portuguese (BR)"],
};

/** Other names for some columns, which mean the same in every file that has the column. */
const alsoColumns: Readonly<Record<string, ReadonlyArray<string>>> = {
  email: ["E-mail address"],
  company: ["Company name"],
  address1: ["Address", "Street"],
  city: ["Town"],
  area: ["Province", "Region"],
  postcode: ["Postal code", "ZIP", "ZIP code"],
  phone: ["Phone number", "Telephone", "Telephone number"],
  taxId: ["VAT number", "VAT ID", "Tax number"],
  cycle: ["Billing cycle"],
  paidUntil: ["Next due date"],
};

/** What each name means. One that is told of two things means neither. */
const byName = (named: ReadonlyArray<readonly [name: string, meaning: string]>): ReadonlyMap<string, string> =>
  new Map(
    pipe(
      Array.groupBy(named, ([name]) => bare(name)),
      Record.toEntries,
      Array.filterMap(([name, all]) => {
        const [meaning, ...others] = Array.dedupe(Array.map(all, ([, each]) => each));
        return meaning === undefined || Array.isReadonlyArrayNonEmpty(others)
          ? Result.failVoid
          : Result.succeed([name, meaning] as const);
      }),
    ),
  );

const isLanguage = Schema.is(Language);
const inEnglish = Array.map(
  ["dialect", "standard"] as const,
  (languageDisplay) => new Intl.DisplayNames("en", { type: "language", languageDisplay }),
);

const namesOf = (word: string): ReadonlyArray<string> => [
  word,
  ...Option.getOrElse(Record.get(alsoWords, word), () => []),
  ...(isLanguage(word)
    ? [endonyms[word], ...Array.flatMap(inEnglish, (names) => Array.fromNullishOr(names.of(word)))]
    : []),
];

/** Countries by their codes, and by their names in every language that wsctl speaks. */
const countryNames = (): ReadonlyMap<string, string> =>
  byName([
    ...Array.map(countries, (code) => [code, code] as const),
    ...Array.flatMap(Language.literals, (language) => {
      const names = new Intl.DisplayNames(language, { type: "region" });
      return Array.map(countries, (code) => [names.of(code) ?? code, code] as const);
    }),
  ]);

type Meaning = (text: string) => Option.Option<string>;

/** What a text means in the columns of a file that have one of a few words or a country. */
export const meaningsIn = (file: ImportFile): Readonly<Record<string, Meaning>> =>
  Record.fromEntries(
    Array.flatMap(columnsOf(file), (column) => {
      const known = Option.flatMap(
        choiceIn(file, column),
        Match.valueTags({
          Words: ({ words }) =>
            Option.some(
              byName(Array.flatMap(words, (word) => Array.map(namesOf(word), (name) => [name, word] as const))),
            ),
          Country: () => Option.some(countryNames()),
          // What is here by a name of its own is only looked for by that.
          Named: () => Option.none(),
        }),
      );
      return Array.map(Option.toArray(known), (names) => {
        const meaning: Meaning = (text) => Option.fromNullishOr(names.get(bare(text)));
        return [column, meaning] as const;
      });
    }),
  );

/**
 * What the headings of a file mean of which nobody knows the column yet, for the columns that no heading has. Where two
 * could be the same column, neither is.
 */
export const columnsBehind = (
  headings: ReadonlyArray<string>,
  missing: ReadonlyArray<string>,
): ReadonlyMap<string, string> => {
  const meant = byName(
    Array.flatMap(missing, (column) =>
      Array.map(
        Option.getOrElse(Record.get(alsoColumns, column), () => []),
        (name) => [name, column] as const,
      ),
    ),
  );
  const found = Array.filterMap(headings, (heading) =>
    Result.map(
      Result.fromNullishOr(meant.get(bare(heading)), Function.constVoid),
      (column) => [heading, column] as const,
    ),
  );
  return new Map(
    Array.filter(found, ([, column]) => Array.filter(found, ([, other]) => other === column).length === 1),
  );
};
