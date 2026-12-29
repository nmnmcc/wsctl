/** In which language each reader gets what is about to be sent: in their own if all of it is written in that, else in another. */
import { Array, Number, Option, pipe, Record, String, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import { endonyms, Language } from "#domain/Language";
import { find, type Translated } from "#domain/Translated";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

/** How many read a language. */
interface Readers {
  readonly language: Language;
  readonly count: number;
}

/** The languages in which something is written. An empty field says nothing in its language. */
export const writtenIn = (part: Translated) =>
  Record.fromEntries(
    Array.flatMap(Language.literals, (language) => {
      const { [language]: text = "" } = part;
      return String.isEmpty(text) ? [] : [[language, text] as const];
    }),
  );

export const ReadIn = <M, A>(
  h: Html.H<M>,
  words: Wording,
  { campaigns: own }: StaffTexts,
  /** What belongs together, such as a title and what stands below it. */
  parts: ReadonlyArray<Partial<Readonly<Record<Language, A>>>>,
  all: ReadonlyArray<Readers>,
) => {
  const { format, house } = words;
  /** Who has none in their language reads that of the house. */
  const readBy = (language: Language): Language =>
    pipe(
      parts,
      Array.map((part) => find(part, [language, house])?.language ?? house),
      Array.findFirst((found) => found !== language),
      Option.getOrElse(() => language),
    );
  const written = Array.flatMap(Language.literals, (language) => {
    const readers = Array.filter(all, (each) => readBy(each.language) === language);
    const count = Number.sumAll(Array.map(readers, Struct.get("count")));
    return count === 0 ? [] : [{ language, readers, count }];
  });
  return Table(h, words, {
    rows: written,
    empty: { text: own.nobody, add: null },
    key: Struct.get("language"),
    columns: [
      { name: own.text, cell: ({ language }) => endonyms[language] },
      {
        name: own.languages,
        cell: ({ readers }) =>
          format.list(Array.map(readers, ({ count, language }) => `${endonyms[language]} ${format.number(count)}`)),
      },
      { name: own.recipients, cell: ({ count }) => format.number(count), isNumber: true },
    ],
  });
};
