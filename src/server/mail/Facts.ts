/** What a mail says of what it is about: a fact for each variable of its template. */
import { Array, Data, Predicate, Record, Redacted, String } from "effect";

import type { Countable, Keyed, List, lists, Variable } from "#domain/Templates";
import type { Messages } from "#localization/Messages";

import { Passage } from "./Passage.ts";

/** Something with a name in front of it, such as what a line of an invoice costs. */
export interface Row {
  readonly label: string;
  readonly value: string;
}

/** What something costs, line by line, or what there is to know, name by name, and the same in one text. */
export class Items extends Data.Class<{
  readonly kind: "costs" | "values";
  readonly text: string;
  readonly rows: ReadonlyArray<Row>;
}> {}

const itemsAs = (kind: Items["kind"], rows: ReadonlyArray<Row>, { mail }: Messages): Items =>
  new Items({
    kind,
    text: Array.join(
      Array.flatMap(rows, ({ label, value }) => {
        // What was chosen for something stands below its name, and costs nothing by itself.
        const [name, ...details] = String.split(label, "\n");
        return [mail.item(name, value), ...details];
      }),
      "\n",
    ),
    rows,
  });

/** The items of what costs something, as a list says them. */
export const itemsOf = (
  lines: ReadonlyArray<{ readonly description: string; readonly amount: string }>,
  messages: Messages,
): Items =>
  itemsAs(
    "costs",
    Array.map(lines, ({ amount, description }) => ({ label: description, value: amount })),
    messages,
  );

/** Values that have names of their own. */
export const valuesOf = (rows: ReadonlyArray<Row>, messages: Messages): Items => itemsAs("values", rows, messages);

/** Things of a kind by their names, and how many they are, as a mail has another word before one than before several. */
export class Listed extends Data.Class<{ readonly text: string; readonly count: number }> {}

export const listed = <A>(things: ReadonlyArray<A>, said: (things: ReadonlyArray<A>) => string): Listed =>
  new Listed({ text: said(things), count: things.length });

/** What is said for a variable. The log does not repeat what is `Redacted`. */
export type Fact = string | Redacted.Redacted<Items | string> | Passage | Items | Listed;
/** What is said for some variables, for lists what each of their entries says, and for custom fields what each says. */
type Told<A> = Readonly<Record<string, A | ReadonlyArray<Readonly<Record<string, A>>> | Readonly<Record<string, A>>>>;
export type Facts = Told<Fact>;

/** What is said for some variables: a fact for each, for a list those of every entry, for fields those by their keys. */
export type FactsFor<Name extends Variable> = {
  readonly [Each in Name]: Each extends List
    ? ReadonlyArray<{ readonly [Part in (typeof lists)[Each][number]]: Fact }>
    : Each extends Keyed
      ? Readonly<Record<string, Fact>>
      : Each extends Countable
        ? Listed
        : Fact;
};

/** What its reader learns. */
export const knownFrom = (fact: Fact): Items | Listed | Passage | string =>
  Redacted.isRedacted(fact) ? Redacted.value(fact) : fact;

/** What the address of a page looks like. A copy of a mail has none where only its reader may go. */
export const isAddress = String.startsWith("http");

export const textOf = (fact: Fact): string => {
  const known = knownFrom(fact);
  return Predicate.isString(known) ? known : known.text;
};

/** What others read in place of a secret. */
export const hidden = (fact: Fact): Fact => (Redacted.isRedacted(fact) ? "••••••••" : fact);

/** A list has an entry after another, and fields have a text by each key. */
export const isList = <A>(told: ReadonlyArray<A> | Readonly<Record<string, unknown>>): told is ReadonlyArray<A> =>
  Array.isArray(told);

const isFact = (told: Facts[string]): told is Fact =>
  Predicate.isString(told) ||
  Redacted.isRedacted(told) ||
  told instanceof Passage ||
  told instanceof Items ||
  told instanceof Listed;

/** The same facts, and those that can be several once more by how many they are. */
export const numbered = (facts: Facts): Facts => {
  const those = (isSo: (count: number) => boolean) =>
    Record.filter(facts, (told): told is Listed => told instanceof Listed && isSo(told.count));
  return { ...facts, one: those((count) => count === 1), several: those((count) => count > 1) };
};

/** Says each fact in another way. Its name says where it is, such as `invoices.0.link`. */
export const each = <A>(facts: Facts, say: (fact: Fact, name: string) => A): Told<A> =>
  Record.map(facts, (told, name) => {
    if (isFact(told)) return say(told, name);
    return isList(told)
      ? Array.map(told, (entry, index) => Record.map(entry, (fact, part) => say(fact, `${name}.${index}.${part}`)))
      : Record.map(told, (fact, key) => say(fact, `${name}.${key}`));
  });

/** Every fact by that name. */
export const byName = (facts: Facts): Readonly<Record<string, Fact>> => {
  const within = (name: string, told: Readonly<Record<string, Fact>>) =>
    Array.map(Record.toEntries(told), ([part, fact]) => [`${name}.${part}`, fact] as const);
  return Record.fromEntries(
    Array.flatMap(Record.toEntries(facts), ([name, told]) => {
      if (isFact(told)) return [[name, told] as const];
      return isList(told)
        ? Array.flatMap(told, (entry, index) => within(`${name}.${index}`, entry))
        : within(name, told);
    }),
  );
};

/** The same facts for somebody else, without what only the reader may know. */
export const concealed = (facts: Facts): Facts => each(facts, hidden);
