/**
 * Reads what other systems answer that promise little: a number can come as a
 * text, a yes in four ways, and nothing as zeros. Whatever is missing is an
 * empty text, as in the files of an import, whose check then finds it.
 *
 * **Example** (A customer of another system)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Answers } from "@nmnmcc/wsctl/plugin"
 *
 * const client = { id: 7, status: "Transferred Away", exempt: "on", closed: "0000-00-00" }
 *
 * deepStrictEqual(Answers.text(client, "id"), "7")
 * deepStrictEqual(Answers.worded(Answers.text(client, "status")), "transferred_away")
 * deepStrictEqual(Answers.isYes(client, "exempt"), true)
 * deepStrictEqual(Answers.dayIn(client, "closed"), "")
 * ```
 *
 * @since 0.1.0
 */
import { Array, BigDecimal, Effect, Match, Option, Predicate, Record, Schema, String } from "effect";

import { textOf } from "#server/mail/HtmlText";

/**
 * An answer, or a part of one, of which nothing is known before it is looked
 * at.
 *
 * @since 0.1.0
 */
export const Answer = Schema.Record(Schema.String, Schema.Unknown);

/**
 * One thing that an answer tells of, by the names of what it says.
 *
 * @since 0.1.0
 */
export type Entry = typeof Answer.Type;

/**
 * Whether something in an answer has names of its own, and is neither a list
 * nor nothing.
 *
 * @since 0.1.0
 */
export const isEntry = Predicate.isObject;

/**
 * An address in the folder in which the other system is installed.
 *
 * @since 0.1.0
 */
export const within = (address: URL, path: string): URL =>
  new URL(path, String.endsWith("/")(address.href) ? address : new URL(`${address.href}/`));

/**
 * What an answer says, whether it is written as a text, a number or a yes.
 *
 * @since 0.1.0
 */
export const text = (entry: Entry, name: string): string =>
  Match.value(entry[name]).pipe(
    Match.when(Match.string, (said) => said),
    Match.when(Match.number, (number) => `${number}`),
    Match.when(true, () => "yes"),
    Match.orElse(() => ""),
  );

/**
 * Whether an answer says yes, in whichever way.
 *
 * @since 0.1.0
 */
export const isYes = (entry: Entry, name: string): boolean =>
  Array.contains(["yes", "on", "1", "true"], text(entry, name));

/**
 * A yes as the files of an import have it. A no is an empty text.
 *
 * @since 0.1.0
 */
export const yes = (is: boolean): string => (is ? "yes" : "");

/**
 * The ID of something else. One of nothing is often written as zero.
 *
 * @since 0.1.0
 */
export const idIn = (entry: Entry, name: string): string => {
  const id = text(entry, name);
  return id === "0" ? "" : id;
};

/**
 * The day of a day or of a moment. One that never was can be written with
 * zeros.
 *
 * @since 0.1.0
 */
export const dayIn = (entry: Entry, name: string): string => {
  const day = String.slice(0, 10)(text(entry, name));
  return String.startsWith("0000")(day) ? "" : day;
};

/**
 * An amount, or zero where there is none.
 *
 * @since 0.1.0
 */
export const decimalIn = (entry: Entry, name: string): BigDecimal.BigDecimal =>
  Option.getOrElse(BigDecimal.fromString(text(entry, name)), () => BigDecimal.fromBigInt(0n));

/**
 * Several amounts added up. What an invoice asks for is not always its total
 * elsewhere, from which something can have been taken already.
 *
 * @since 0.1.0
 */
export const sumOf = (entry: Entry, names: ReadonlyArray<string>): string =>
  BigDecimal.format(BigDecimal.sumAll(Array.map(names, (name) => decimalIn(entry, name))));

/**
 * The share of a tax in percent, for an answer that only tells what it came
 * to. It is as exact as that amount is.
 *
 * **Example** (A tax and what it was charged on)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { BigDecimal } from "effect"
 * import { Answers } from "@nmnmcc/wsctl/plugin"
 *
 * deepStrictEqual(Answers.rateOf(BigDecimal.fromStringUnsafe("3.80"), BigDecimal.fromStringUnsafe("20")), "19")
 * ```
 *
 * @since 0.1.0
 */
export const rateOf = (tax: BigDecimal.BigDecimal, net: BigDecimal.BigDecimal): string =>
  Option.match(BigDecimal.divide(tax, net), {
    onNone: () => "",
    onSome: (share) => BigDecimal.format(BigDecimal.round(BigDecimal.multiply(share, hundred), { scale: 2 })),
  });
const hundred = BigDecimal.fromBigInt(100n);

/**
 * An amount, which is in the currency of its customer in the files. One in
 * another currency keeps the name of that, by which the check finds it, as it
 * would be another amount without.
 *
 * @since 0.1.0
 */
export const inCurrency = (amount: string, currency: string, own: string): string =>
  currency === own || currency === "" || amount === "" ? amount : `${amount} ${currency}`;

/**
 * Whether an amount is zero or missing.
 *
 * @since 0.1.0
 */
export const isNothing = (amount: string): boolean => Number(amount) === 0;

/**
 * What a list has that has names of its own. Anything but a list has nothing.
 *
 * @since 0.1.0
 */
export const entriesIn = (list: unknown): ReadonlyArray<Entry> =>
  Array.isArray(list) ? Array.filter(list, isEntry) : [];

/**
 * What an entry has several of, such as the lines of an invoice.
 *
 * @since 0.1.0
 */
export const partsOf = (entry: Entry, name: string): ReadonlyArray<Entry> => entriesIn(entry[name]);

/**
 * How many of something all entries have together.
 *
 * @since 0.1.0
 */
export const count = (entries: ReadonlyArray<Entry>, of: (entry: Entry) => number): number =>
  Array.reduce(entries, 0, (sum, entry) => sum + of(entry));

/**
 * So many questions are asked at a time, as people work there meanwhile. It is
 * given to `Effect.forEach`.
 *
 * @since 0.1.0
 */
export const politely = { concurrency: 4 };

/**
 * A status as wsctl writes it. Many call one as wsctl does but for how they
 * write it, such as `Transferred Away`.
 *
 * @since 0.1.0
 */
export const worded = (name: string): string => String.replaceAll(/[\s-]+/g, "_")(String.toLowerCase(name));

const languages: Readonly<Record<string, string>> = {
  english: "en",
  german: "de",
  french: "fr",
  japanese: "ja",
  "portuguese-br": "pt-BR",
  chinese: "zh-Hans",
};

/**
 * The language that goes by its English name, or none if wsctl does not speak
 * it.
 *
 * @since 0.1.0
 */
export const languageNamed = (name: string): string => languages[String.toLowerCase(name)] ?? "";

/**
 * The language that is written with its country, such as `de_DE` or `en-us`, or
 * none if wsctl does not speak it.
 *
 * @since 0.1.0
 */
export const languageTagged = (written: string): string => {
  const [language, region = ""] = String.split(String.toLowerCase(written), /[_-]/);
  if (language === "zh") return Array.contains(["tw", "hk", "mo", "hant"], region) ? "zh-Hant" : "zh-Hans";
  if (language === "pt") return region === "br" ? "pt-BR" : "";
  return Array.contains(["en", "de", "fr", "ja"], language) ? language : "";
};

/**
 * Gives each a name of its own, where others can have several that are called
 * the same.
 *
 * @since 0.1.0
 */
export const namedApart = <A extends { readonly name: string }>(all: ReadonlyArray<A>): ReadonlyArray<A> =>
  Array.flatMap(Record.values(Array.groupBy(all, ({ name }) => String.toLowerCase(name))), ([first, ...others]) => [
    first,
    ...Array.map(others, (one, index) => ({ ...one, name: `${one.name} (${index + 2})` })),
  ]);

/**
 * A text that can be written as HTML, as plain text. Any other is what it
 * says.
 *
 * @since 0.1.0
 */
export const plainly = (written: string): Effect.Effect<string> =>
  /<[a-z/!][^>]*>/i.test(written) ? Effect.map(textOf(written), String.trim) : Effect.succeed(written);
