/**
 * The plan of an import as a form holds it. What the files call or write otherwise is a list there, and an entry of it can
 * wait for somebody to say what it means here.
 */
import { Array, Option, pipe, Predicate, Record, Result, Schema, SchemaTransformation, String } from "effect";

import { FormerAddress } from "#domain/FormerAddresses";
import { DayOrder, DecimalMark, ImportFile, ImportPlan, type ImportReport } from "#domain/Imports";

/** A column of a file, and what it is called here. Nothing is read from it as long as it is called nothing. */
const Column = Schema.Struct({ file: ImportFile, there: Schema.String, here: Schema.NullOr(Schema.String) });
type Column = typeof Column.Type;

/** What stands in a column of a file, and what it means here. */
const Value = Schema.Struct({ ...Column.fields, column: Schema.String });
type Value = typeof Value.Type;

const Held = Schema.Struct({
  source: Schema.String,
  days: DayOrder,
  decimal: DecimalMark,
  /** Without one, the times are of the company. */
  timeZone: Schema.NullOr(Schema.String),
  columns: Schema.Array(Column),
  values: Schema.Array(Value),
  /** The customers who are the same as those here, by their IDs there. */
  same: Schema.Array(Schema.String),
  /** What a reader has said of the addresses there, which goes along as it is. */
  addresses: Schema.Array(FormerAddress),
  /** The day on which the files were written, if a reader has said it. */
  readOn: Schema.NullOr(Schema.String),
});
type Held = typeof Held.Type;

type Written = typeof ImportPlan.Encoded;

/** What other systems call the files that they write, without what is no letter. */
const alsoFiles: Readonly<Partial<Record<ImportFile, ReadonlyArray<string>>>> = {
  groups: ["clientgroups", "customergroups"],
  options: ["configurableoptions", "configoptions"],
  prices: ["pricing"],
  fields: ["customfields"],
  extensions: ["tlds", "domainpricing"],
  customers: ["clients", "users"],
  services: ["hosting"],
  lines: ["invoicelines", "invoiceitems", "lineitems"],
  payments: ["transactions"],
  messages: ["replies", "ticketreplies", "ticketmessages"],
};

/** The records that a file has by its name, unless another one has them already. */
export const kindNamed = (name: string, taken: ReadonlyArray<ImportFile | null>): ImportFile | null => {
  const word = pipe(name, String.toLowerCase, String.replace(/\.csv$/u, ""), String.replaceAll(/[^\p{L}]/gu, ""));
  return Option.getOrNull(
    Array.findFirst(
      ImportFile.literals,
      (kind) => (word === kind || Array.contains(alsoFiles[kind] ?? [], word)) && !Array.contains(taken, kind),
    ),
  );
};

/** The entries by a name of each, with what is made of those that share it. */
const under = <A, B>(
  entries: ReadonlyArray<A>,
  nameOf: (entry: A) => string,
  make: (own: ReadonlyArray<A>) => B,
): Readonly<Record<string, B>> => Record.map(Array.groupBy(entries, nameOf), make);

const meant = <Entry extends Column>(entries: ReadonlyArray<Entry>) =>
  Array.flatMap(entries, ({ here, ...entry }) => (here === null ? [] : [{ ...entry, here }]));

const planOf = ({ columns, readOn, timeZone, values, ...plan }: Held): Written => ({
  ...plan,
  ...(readOn === null ? {} : { readOn }),
  ...(timeZone === null ? {} : { timeZone }),
  columns: under(
    meant(columns),
    ({ file }) => file,
    (own) =>
      under(
        own,
        ({ here }) => here,
        (same) => {
          const [first, ...others] = Array.map(same, ({ there }) => there);
          return first === undefined ? "" : Array.isReadonlyArrayEmpty(others) ? first : ([first, ...others] as const);
        },
      ),
  ),
  // One that means something by its name would be read again if nothing was said of it.
  unread: under(
    Array.filter(columns, ({ here }) => here === null),
    ({ file }) => file,
    (own) => Array.map(own, ({ there }) => there),
  ),
  values: under(
    meant(values),
    ({ file }) => file,
    (own) =>
      under(
        own,
        ({ column }) => column,
        (same) => Record.fromEntries(Array.map(same, ({ here, there }) => [there, here] as const)),
      ),
  ),
});

/** What a plan says of each file. A file that there cannot be says nothing. */
const ofFiles = <A, B>(
  said: Readonly<Record<string, Readonly<Record<string, A>>>> | undefined,
  make: (file: ImportFile, name: string, what: A) => ReadonlyArray<B>,
): ReadonlyArray<B> =>
  Array.flatMap(ImportFile.literals, (file) =>
    Array.flatMap(Record.toEntries(said?.[file] ?? {}), ([name, what]) => make(file, name, what)),
  );

const heldOf = ({
  addresses = [],
  columns,
  days = "ymd",
  decimal = ".",
  readOn,
  same = [],
  source,
  timeZone,
  unread = {},
  values,
}: Written): Held => ({
  source,
  days,
  decimal,
  timeZone: timeZone ?? null,
  readOn: readOn ?? null,
  same,
  addresses,
  columns: [
    ...ofFiles(columns, (file, here, there) =>
      Array.map(Predicate.isString(there) ? [there] : there, (each) => ({ file, there: each, here })),
    ),
    ...Array.flatMap(ImportFile.literals, (file) =>
      Array.map(unread[file] ?? [], (there) => ({ file, there, here: null })),
    ),
  ],
  values: ofFiles(values, (file, column, meanings) =>
    Array.map(Record.toEntries(meanings), ([there, here]) => ({ file, column, there, here })),
  ),
});

export const PlanInput = Held.pipe(
  Schema.decodeTo(ImportPlan, SchemaTransformation.transform<Written, Held>({ decode: planOf, encode: heldOf })),
);
export type PlanValues = typeof PlanInput.Encoded;

/** The same entry twice is one, and the first of them says what it means. */
const once = <Entry extends Column>(entries: ReadonlyArray<Entry>, nameOf: (entry: Entry) => string) =>
  Array.dedupeWith(entries, (one, other) => one.file === other.file && nameOf(one) === nameOf(other));

/** The same plan, with a place for all that a report has found and nobody knows. */
export const withUnknown = (
  { columns, values, ...plan }: PlanValues,
  { guessed, ignored, unassigned }: Pick<ImportReport, "guessed" | "ignored" | "unassigned">,
): PlanValues => ({
  ...plan,
  columns: once(
    [
      ...columns,
      ...Array.map(guessed, ({ column, file, here }) => ({ file, there: column, here })),
      ...Array.map(ignored, ({ column, file }) => ({ file, there: column, here: null })),
    ],
    ({ there }) => there,
  ),
  values: once(
    [...values, ...Array.map(unassigned, ({ column, file, value }) => ({ file, column, there: value, here: null }))],
    ({ column, there }) => `${column}.${there}`,
  ),
});

/** Only a name is often divided among several columns, which then are read together. */
const divided = "name";

/** The names here that are still free for a column of a file. */
export const freeFor = <Name extends string>(
  { columns }: Pick<PlanValues, "columns">,
  { file, there }: Pick<Column, "file" | "there">,
  all: ReadonlyArray<Name>,
): ReadonlyArray<Name> =>
  pipe(
    columns,
    Array.filter((other) => other.file === file && other.there !== there),
    Array.filterMap(({ here }) => (Predicate.isNull(here) ? Result.failVoid : Result.succeed(here))),
    Array.filter((here) => here !== divided),
    (taken) => Array.filter(all, (name) => !Array.contains(taken, name)),
  );
