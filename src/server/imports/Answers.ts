/**
 * What the readers of other systems share: how to read answers that promise little, and how what was read becomes the
 * files and the plan of an import.
 */
import { Array, BigDecimal, Effect, Match, Option, Predicate, Record, Schema, String } from "effect";

import { ImportFile, type ImportPlan } from "#domain/Imports";

import { fileOf, type Lines } from "./Reading.ts";

/** An answer, or a part of one, of which nothing is known before it is looked at. */
export const Answer = Schema.Record(Schema.String, Schema.Unknown);
export type Entry = typeof Answer.Type;

export const isEntry = Predicate.isObject;

/**
 * What somebody has to know of besides the files, as it is not brought or comes in another way:
 * - `drafts`: invoices that were never issued
 * - `returns`: invoices that only reverse another one, which comes as refunded
 * - `attachments`: files of tickets
 * - `fields`: values of custom fields
 * - `options`: configurable options of services
 * - `extras`: what domains have besides the name, such as the protection of their owner
 * - `people`: people who sign in to an account beside its owner
 * - `passwords`: accounts of which no password came
 * - `uninvoiced`: services for which the other system writes no invoices, as wsctl will
 * - `ending`: services that end there with what is paid, and go on here
 * - `marked`: texts that were written as HTML, such as `R&amp;D`, and are plain ones in the files
 */
export type Told =
  | "drafts"
  | "returns"
  | "attachments"
  | "fields"
  | "options"
  | "extras"
  | "people"
  | "passwords"
  | "uninvoiced"
  | "ending"
  | "marked";

/** An address in the folder in which the other system is installed. */
export const within = (address: URL, path: string): URL =>
  new URL(path, String.endsWith("/")(address.href) ? address : new URL(`${address.href}/`));

/** What an answer says, whether it is written as a text, a number or a yes. */
export const text = (entry: Entry, name: string): string =>
  Match.value(entry[name]).pipe(
    Match.when(Match.string, (said) => said),
    Match.when(Match.number, (number) => `${number}`),
    Match.when(true, () => "yes"),
    Match.orElse(() => ""),
  );

export const isYes = (entry: Entry, name: string): boolean =>
  Array.contains(["yes", "on", "1", "true"], text(entry, name));
export const yes = (is: boolean): string => (is ? "yes" : "");

/** An ID of nothing is often written as zero. */
export const idIn = (entry: Entry, name: string): string => {
  const id = text(entry, name);
  return id === "0" ? "" : id;
};

/** The day of a day or of a moment. One that never was can be written with zeros. */
export const dayIn = (entry: Entry, name: string): string => {
  const day = String.slice(0, 10)(text(entry, name));
  return String.startsWith("0000")(day) ? "" : day;
};

/** An amount, or zero where there is none. */
export const decimalIn = (entry: Entry, name: string): BigDecimal.BigDecimal =>
  Option.getOrElse(BigDecimal.fromString(text(entry, name)), () => BigDecimal.fromBigInt(0n));

/** What an invoice asks for is not always its total elsewhere, from which something can have been taken already. */
export const sumOf = (entry: Entry, names: ReadonlyArray<string>): string =>
  BigDecimal.format(BigDecimal.sumAll(Array.map(names, (name) => decimalIn(entry, name))));

export const isNothing = (amount: string): boolean => Number(amount) === 0;

/** What a transaction has moved, where what came in and what went out are written apart. */
export const movedBy = (paid: string, returned: string): string => (isNothing(paid) ? `-${returned}` : paid);

export const entriesIn = (list: unknown): ReadonlyArray<Entry> =>
  Array.isArray(list) ? Array.filter(list, isEntry) : [];

/** What an entry has several of, such as the lines of an invoice. */
export const partsOf = (entry: Entry, name: string): ReadonlyArray<Entry> => entriesIn(entry[name]);

export const count = (entries: ReadonlyArray<Entry>, of: (entry: Entry) => number): number =>
  Array.reduce(entries, 0, (sum, entry) => sum + of(entry));

/** So many questions are asked at a time, as people work there meanwhile. */
export const politely = { concurrency: 4 };

/** Many call a status as wsctl does but for how they write it, such as `Transferred Away`. */
export const worded = (name: string): string => String.replaceAll(/[\s-]+/g, "_")(String.toLowerCase(name));

const languages: Readonly<Record<string, string>> = {
  english: "en",
  german: "de",
  french: "fr",
  japanese: "ja",
  "portuguese-br": "pt-BR",
  chinese: "zh-Hans",
};

/** The language that goes by its English name, or none if wsctl does not speak it. */
export const languageNamed = (name: string): string => languages[String.toLowerCase(name)] ?? "";

/**
 * How an invoice is called. Where invoices get numbers of their own when they are paid, an unpaid one without a number is
 * only a request for payment. Elsewhere its ID is its number.
 */
export const namesOf = (id: string, number: string, isRequestable: boolean) =>
  isRequestable && number === "" ? { number: "", proforma: id } : { number: number || id, proforma: "" };

const marks: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#34;": '"',
  "&#39;": "'",
  "&#039;": "'",
  "&apos;": "'",
  "&amp;": "&",
};
const mark = new RegExp(Array.join(Record.keys(marks), "|"), "g");

/** A text in which every such sign is written as HTML wants it was written as HTML. Any other is what it says. */
const isMarked = (written: string): boolean =>
  !/[<>"]/.test(written) &&
  Option.isSome(String.search(mark)(written)) &&
  !String.includes("&")(String.replaceAll(mark, "")(written));

const unmarked = (written: string): string =>
  // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Effect's own does not ask a function.
  isMarked(written) ? written.replace(mark, (sign) => marks[sign] ?? sign) : written;

/** What was read as the files and the plan of an import, with what somebody has to know of besides. */
export const taken = Effect.fnUntraced(function* (
  plan: typeof ImportPlan.Encoded,
  lines: Readonly<Record<ImportFile, Lines>>,
  told: Readonly<Partial<Record<Told, number>>>,
) {
  const files = yield* Effect.forEach(
    Array.filter(ImportFile.literals, (file) => Array.isReadonlyArrayNonEmpty(lines[file])),
    (file) => Effect.map(fileOf(file, Array.map(lines[file], Record.map(unmarked))), (bytes) => [file, bytes] as const),
  );
  const marked = Array.filter(Array.flatMap(Record.values(lines), Array.flatMap(Record.values)), isMarked).length;
  return { files: Record.fromEntries(files), plan, told: { ...told, marked } };
});
