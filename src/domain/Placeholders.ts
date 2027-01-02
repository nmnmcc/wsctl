/** Words in double braces that stand for something in what staff write to whoever asked. */
import { Array, Option, pipe, Predicate, Schema, String } from "effect";

import { escaped } from "./Markdown.ts";

export const Placeholder = Schema.Literals([
  "name",
  "ticket",
  "subject",
  "department",
  "product",
  "domain",
  "invoice",
  "staff",
  "company",
]);
export type Placeholder = typeof Placeholder.Type;

const isPlaceholder = Schema.is(Placeholder);

const ofFields = "fields.";

/** What a custom field of the ticket or of its customer is called among them, such as `fields.server_name`. */
export const fieldPlaceholder = (key: string): string => `${ofFields}${key}`;

/** Nothing, as long as it is not known yet. */
const Fact = Schema.NullOr(Schema.String);

/** What the placeholders stand for in one text. What there is nothing for is an empty text. */
export const Facts = Schema.Struct({
  /** Whoever asked. */
  name: Fact,
  /** The number of the ticket. */
  ticket: Fact,
  subject: Fact,
  department: Fact,
  /** The service that the ticket is about, and its domain. */
  product: Fact,
  domain: Fact,
  /** The number of the invoice that the ticket is about. */
  invoice: Fact,
  /** Whoever answers. */
  staff: Fact,
  /** The operator. */
  company: Fact,
  /** The values of the custom fields that can be named, by their keys. */
  fields: Schema.Record(Schema.String, Fact),
});
export type Facts = typeof Facts.Type;

/**
 * Code in a text with marks, or else a word in double braces. Code begins with all the marks that stand together, as in
 * Markdown. If fewer of them could begin it as well, a long row of them would be gone through again for each.
 */
const sought = /((?<!`)`+(?!`)|(?<!~)~{3,}(?!~))[^]*?\1|\{\{\s*([\w.]+)\s*\}\}/g;

/** The words in double braces that are not within code. */
const namesIn = (text: string): ReadonlyArray<string> =>
  Array.flatMap(Array.fromIterable(String.matchAll(text, sought)), ([, , name]) => (name === undefined ? [] : [name]));

/** Whether anything is to be put into a text. */
export const isOpenText = (text: string): boolean => Array.isReadonlyArrayNonEmpty(namesIn(text));

/** The key of the field that a word in double braces names, if it names one. */
const fieldOf = (name: string): Option.Option<string> =>
  String.startsWith(ofFields)(name) ? Option.some(String.slice(name, ofFields.length)) : Option.none();

/**
 * A piece of a text with placeholders: what was written, what one of them stands for, or a gap. That is a placeholder
 * that still stands there, as there is nothing for it, or nobody knows it yet.
 */
export const FilledPart = Schema.Struct({
  text: Schema.String,
  kind: Schema.Literals(["written", "fact", "gap"]),
});
export type FilledPart = typeof FilledPart.Type;

/** What a word in double braces stands for, if wsctl knows it. */
const factOf = (name: string, facts: Facts): Option.Option<string | null> =>
  isPlaceholder(name)
    ? Option.some(facts[name])
    : Option.flatMap(fieldOf(name), (key) => Option.fromUndefinedOr(facts.fields[key]));

/** The words that wsctl knows in a text, where they stand, and what each stands for. */
const knownIn = (text: string, facts: Facts) =>
  pipe(
    Array.fromIterable(String.matchAll(text, sought)),
    Array.flatMap(({ 0: word, 2: name, index = 0 }) =>
      name === undefined
        ? []
        : Option.match(factOf(name, facts), {
            onNone: () => [],
            onSome: (fact) => [{ word, start: index, end: index + word.length, fact }],
          }),
    ),
  );

/**
 * The pieces of a text once it is known what its words in double braces stand for, so that whoever is about to send it
 * sees what was put in, and what is still to be filled in.
 *
 * **Example** (A canned reply)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { partsOf } from "#domain/Placeholders";
 *
 * const facts = {
 *   name: "Lena",
 *   ticket: "FJF5U9KX",
 *   subject: "Mail",
 *   department: "Support",
 *   product: "",
 *   domain: "",
 *   invoice: "",
 *   staff: "Ada",
 *   company: "Aoi Hosting",
 *   fields: {},
 * };
 *
 * deepStrictEqual(partsOf("Hello {{name}}, how is `{{name}}`? {{domain}}", facts), [
 *   { text: "Hello ", kind: "written" },
 *   { text: "Lena", kind: "fact" },
 *   { text: ", how is `{{name}}`? ", kind: "written" },
 *   { text: "{{domain}}", kind: "gap" },
 * ]);
 * ```
 */
export const partsOf = (text: string, facts: Facts): ReadonlyArray<FilledPart> => {
  const known = knownIn(text, facts);
  const starts = [0, ...Array.map(known, ({ end }) => end)];
  return Array.filter(
    Array.flatMap(starts, (start, index): ReadonlyArray<FilledPart> => {
      const next = known[index];
      const written: FilledPart = { text: String.slice(start, next?.start)(text), kind: "written" };
      if (next === undefined) return [written];
      const { fact, word } = next;
      return [
        written,
        Predicate.isNull(fact) || String.isEmpty(fact)
          ? { text: word, kind: "gap" }
          : { text: escaped(fact), kind: "fact" },
      ];
    }),
    ({ text: piece }) => String.isNonEmpty(piece),
  );
};

/**
 * The words in double braces in whose place nothing would stand, as there is nothing for them. Those of which nobody
 * knows it yet are not among them.
 *
 * **Example** (A ticket about no domain)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { gapsIn } from "#domain/Placeholders";
 *
 * const facts = {
 *   name: "Lena",
 *   ticket: null,
 *   subject: "Mail",
 *   department: "Support",
 *   product: "",
 *   domain: "",
 *   invoice: "",
 *   staff: "Ada",
 *   company: "Aoi Hosting",
 *   fields: {},
 * };
 *
 * deepStrictEqual(gapsIn("Hello {{name}}, {{domain}} works again ({{ticket}}).", facts), ["{{domain}}"]);
 * ```
 */
export const gapsIn = (text: string, facts: Facts): ReadonlyArray<string> =>
  Array.dedupe(Array.flatMap(knownIn(text, facts), ({ fact, word }) => (fact === "" ? [word] : [])));

/**
 * Puts what they stand for in the place of the words that wsctl knows, and nothing where there is nothing for them.
 * Others stay, and so does everything in code, which may be about such words itself. Nothing that is put in means
 * anything as Markdown.
 *
 * **Example** (A canned reply)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { filled } from "#domain/Placeholders";
 *
 * const facts = {
 *   name: "Lena",
 *   ticket: "FJF5U9KX",
 *   subject: "Mail",
 *   department: "Support",
 *   product: "",
 *   domain: "",
 *   invoice: "",
 *   staff: "Ada",
 *   company: "Aoi *Hosting*",
 *   fields: { server_name: "web1", port: "" },
 * };
 *
 * deepStrictEqual(
 *   filled("Hello {{name}}, write `{{name}}`. {{fields.server_name}}{{fields.port}} {{company}}", facts),
 *   "Hello Lena, write `{{name}}`. web1 Aoi \\*Hosting\\*",
 * );
 * ```
 */
export const filled = (text: string, facts: Facts): string =>
  Array.join(
    Array.map(partsOf(text, facts), (part) => (part.kind === "gap" ? "" : part.text)),
    "",
  );

/**
 * The first word in double braces that would not be put in: neither one that
 * wsctl knows, nor a field with one of these keys.
 *
 * **Example** (A field that is not there)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 * import { Option } from "effect";
 *
 * import { unknownIn } from "#domain/Placeholders";
 *
 * const text = "Hello {{name}}, your server {{fields.server_name}} is ready at {{fields.address}}.";
 *
 * deepStrictEqual(unknownIn(text, ["server_name"]), Option.some("fields.address"));
 * deepStrictEqual(unknownIn("Write `{{anything}}`.", []), Option.none());
 * ```
 */
export const unknownIn = (text: string, keys: ReadonlyArray<string>): Option.Option<string> =>
  Array.findFirst(
    namesIn(text),
    (name) => !isPlaceholder(name) && !Option.exists(fieldOf(name), (key) => Array.contains(keys, key)),
  );
