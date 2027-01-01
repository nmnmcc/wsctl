/**
 * Tables as files. They are for people with a spreadsheet, so they are
 * written as the spreadsheets of their readers expect it: where a comma
 * separates decimals, a semicolon separates fields, or else each row would
 * end up in one cell. Programs have the API.
 */
import { Array, Option, pipe, Predicate, Stream, String } from "effect";

/**
 * Without this mark Excel takes the file for one in the old encoding of its
 * country and shows garbage for everything but English. Other programs
 * ignore it.
 */
const mark = Uint8Array.of(0xef, 0xbb, 0xbf);

/** What separates decimals for the readers of a language. */
export const decimalOf = (locale: string): string =>
  pipe(
    new Intl.NumberFormat(locale).formatToParts(0.5),
    Array.findFirst(({ type }) => type === "decimal"),
    Option.match({ onNone: () => ".", onSome: ({ value }) => value }),
  );

/** Spreadsheets take a text that begins like this for a formula. East Asian ones take the wide signs, too. */
const isFormula = /^[-+=@\t\r\n＝＋－＠]/u;

const isNumber = /^-?\d+([.,٫]\d+)?%?$/u;

/** Anyone can choose a name that does something in the spreadsheet of its reader. The apostrophe makes it a text. */
const harmless = (text: string): string => (isFormula.test(text) && !isNumber.test(text) ? `'${text}` : text);

/** What stood in a field before it was made harmless. */
export const asWritten = (field: string): string =>
  String.startsWith("'")(field) && isFormula.test(String.slice(1)(field)) ? String.slice(1)(field) : field;

/** What is in a field, and what a program that reads it wants of it besides. */
export type Field =
  | string
  | {
      readonly text: string;
      /** It stands in quotes whatever is in it, for a program that tells by them that it is no number. */
      readonly isQuoted: boolean;
      /** How many signs the program takes at most. The rest is cut off. */
      readonly longest?: number | undefined;
    };

/** In what the files for one kind of reader differ from those for another. */
export interface Target {
  readonly delimiter: "," | ";";
  /** What stands before everything else. */
  readonly mark: Uint8Array | null;
  readonly encode: (text: string) => Uint8Array;
}

const encoder = new TextEncoder();
const utf8 = { mark, encode: (text: string) => encoder.encode(text) };

/** For people whose spreadsheet writes decimals like this. */
export const forSpreadsheets = (decimal: string): Target => ({ ...utf8, delimiter: decimal === "," ? ";" : "," });

/** For wsctl to read again, and for other programs that do not ask for anything else. */
export const forPrograms: Target = { ...utf8, delimiter: "," };

/**
 * Rows of fields as a file. Every table that leaves wsctl is written here, so that none has a text that does anything.
 * The encoder of Effect puts quotes only where it has to, which is not enough for every program.
 */
export const written = <E, R>(
  rows: Stream.Stream<ReadonlyArray<Field>, E, R>,
  { delimiter, encode, mark: first }: Target,
): Stream.Stream<Uint8Array, E, R> => {
  const fieldOf = (field: Field): string => {
    const { isQuoted, longest, text } = Predicate.isString(field)
      ? { text: field, isQuoted: false, longest: undefined }
      : field;
    const shown = String.slice(0, longest)(harmless(text));
    return isQuoted || String.includes(delimiter)(shown) || /["\r\n\uFEFF]/u.test(shown)
      ? `"${String.replaceAll('"', '""')(shown)}"`
      : shown;
  };
  // A row with nothing but one empty field would be read as none.
  const lineOf = (row: ReadonlyArray<Field>): string => {
    const line = Array.join(Array.map(row, fieldOf), delimiter);
    return `${line === "" && row.length === 1 ? '""' : line}\r\n`;
  };
  return Stream.concat(
    Stream.fromIterable(first === null ? [] : [first]),
    Stream.mapArray(rows, (some) => Array.of(encode(Array.join(Array.map(some, lineOf), "")))),
  );
};
