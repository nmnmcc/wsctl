/**
 * Reads the files of an import as its plan says. A file that is not what the plan takes it for is a fault of its own, as
 * nothing in it can be trusted then. What is wrong with one line is only wrong with that line.
 */
import {
  Array,
  type DateTime,
  Effect,
  Option,
  Order,
  pipe,
  Predicate,
  Record,
  Result,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { Csv } from "effect/encoding";

import {
  type ColumnsOf,
  columnsFor,
  columnsOf,
  ImportFile,
  type ImportKind,
  isEmpty,
  type ImportFault,
  type ImportPlan,
  type ImportProblem,
  type ImportReport,
  type RowOf,
  isPartFile,
  neededIn,
  type PartFile,
  partsOf,
} from "#domain/Imports";
import type { Language } from "#domain/Language";
import * as Problem from "#domain/Problem";
import { asWritten } from "#localization/Sheets";

import { plain } from "../Csv.ts";
import { columnsBehind, meaningsIn } from "./Meanings.ts";

/** The files that somebody has given, as they are. */
export type Files = Readonly<Partial<Record<ImportFile, Uint8Array>>>;

/** What stands in the columns of a line, as it was written. An empty field is none. */
type Cells = Readonly<Record<string, string>>;

/** A line of a file, with the record that it is, or with what is wrong with it. */
export interface Row<File extends ImportFile> {
  readonly line: number;
  readonly cells: Cells;
  readonly read: Result.Result<RowOf<File>, ReadonlyArray<ImportProblem>>;
}

/** The records of a file, without the lines that are none. */
export const readIn = <File extends ImportFile>(rows: ReadonlyArray<Row<File>>): ReadonlyArray<RowOf<File>> =>
  Array.filterMap(rows, Struct.get("read"));

export type Tables = { readonly [File in ImportFile]: ReadonlyArray<Row<File>> };

export interface Reading {
  readonly tables: Tables;
  /** The columns that each file has of those that mean something here. */
  readonly columns: Readonly<Record<ImportFile, ReadonlyArray<string>>>;
  readonly faults: ReadonlyArray<ImportProblem>;
  readonly ignored: ReadonlyArray<{ readonly file: ImportFile; readonly column: string }>;
  readonly guessed: ImportReport["guessed"];
}

export const problemIn = (
  file: ImportFile,
  line: number,
  column: string | null,
  fault: ImportFault,
): ImportProblem => ({ file, line, column, fault });

/** What a line lacks because its file has no such column is wrong with the file. The line only needs it. */
export const withColumns =
  (columns: Reading["columns"]) =>
  (problem: ImportProblem): ImportProblem => {
    const { column, fault, file } = problem;
    const isMissing = fault._tag === "Field" && fault.problem._tag === "Missing";
    return isMissing && column !== null && !Array.contains(columns[file], column)
      ? { ...problem, fault: { _tag: "NoColumn" } }
      : problem;
  };

/** What of a value a report tells, so that a whole letter in the wrong column does not fill it. */
const longest = 60;

/** What stands in these is told nobody. What was filled in for a field can be a password as well. */
const secrets: Readonly<Partial<Record<ImportFile, ReadonlyArray<string>>>> = {
  customers: ["passwordHash"],
  contacts: ["passwordHash"],
  methods: ["token"],
  mandates: ["number"],
  services: ["password"],
  answers: ["value"],
};
export const isSecret = (file: ImportFile, column: string): boolean => Array.contains(secrets[file] ?? [], column);

/** What stood where something else belongs, as far as a report may say it. */
const toldOf = (file: ImportFile, column: string, cell: string | undefined): { readonly value?: string } => {
  const text = String.trim(cell ?? "");
  if (text === "" || isSecret(file, column)) return {};
  return { value: text.length > longest ? `${String.slice(0, longest)(text)}…` : text };
};

/** People write the names of columns with spaces and capitals of their own. */
const folded = (name: string): string => pipe(name, String.toLowerCase, String.replaceAll(/[\s_-]/g, ""));

/** Spreadsheets of some countries separate fields with a semicolon, as a comma separates decimals there. */
const delimiterOf = (text: string): string => {
  const [head = ""] = /^[^\r\n]*/.exec(text) ?? [];
  const count = (mark: string) => String.split(head, mark).length;
  return Array.max([",", ";", "\t"], Order.mapInput(Order.Number, count));
};

interface Sheet {
  /** The columns that it has of those that mean something here. */
  readonly columns: ReadonlyArray<string>;
  readonly lines: ReadonlyArray<{ readonly line: number; readonly cells: Cells }>;
  readonly faults: ReadonlyArray<ImportProblem>;
  readonly ignored: ReadonlyArray<string>;
  /** The columns that go by another name than here, with the one here. */
  readonly guessed: ReadonlyArray<{ readonly column: string; readonly here: string }>;
}

const broken = (file: ImportFile, line: number, fault: ImportFault): Sheet => ({
  columns: [],
  lines: [],
  faults: [problemIn(file, line, null, fault)],
  ignored: [],
  guessed: [],
});

const utf8 = new TextDecoder("utf-8", { fatal: true });
const decoded = Option.liftThrowable((bytes: Uint8Array) => utf8.decode(bytes));

/** What a file says. Text of two bytes for each sign can pass as UTF-8, but it has signs that no text has. */
const textOf = (bytes: Uint8Array): Option.Option<string> =>
  Option.filter(decoded(bytes), (text) => !String.includes("\0")(text));

/** What the plan says of a file or a column. A name that nothing has says nothing. */
const saidOf = <A>(said: Readonly<Record<string, Readonly<Record<string, A>>>>, name: string) =>
  Record.get(said, name).pipe(Option.getOrElse((): Readonly<Record<string, A>> => ({})));

/** Takes a file apart. Every column goes by its name here, also if the file calls it something else. */
const sheetOf = Effect.fnUntraced(function* (file: ImportFile, bytes: Uint8Array, plan: ImportPlan) {
  const names = saidOf(plan.columns, file);
  const unread = Option.getOrElse(Record.get(plan.unread, file), () => []);
  const text = textOf(bytes);
  if (Option.isNone(text)) return broken(file, 1, { _tag: "NotUtf8" });
  const records = yield* Stream.succeed(bytes).pipe(
    Stream.pipeThroughChannel(Csv.decodeWithPosition({ delimiter: delimiterOf(text.value), ignoreEmptyLines: true })),
    Stream.runCollect,
    Effect.result,
  );
  if (Result.isFailure(records)) return broken(file, records.failure.line, { _tag: "Unreadable" });
  const filled = Array.filter(records.success, ({ cells }) => Array.some(cells, String.isNonEmpty));
  if (!Array.isReadonlyArrayNonEmpty(filled)) return broken(file, 1, { _tag: "Unreadable" });
  const [headings, ...rows] = filled;

  const known = columnsOf(file);
  const headed = Array.map(headings.cells, (heading, index) => ({ heading, index, name: folded(heading) }));
  const saidOfColumn = (column: string): ReadonlyArray<string> => {
    const said = names[column];
    return said === undefined ? [] : Predicate.isString(said) ? [said] : said;
  };
  // What the plan says of a heading holds, whatever that would mean otherwise.
  const settled = new Set(Array.map([...unread, ...Array.flatMap(known, saidOfColumn)], (heading) => folded(heading)));
  const named = Array.flatMap(known, (column) => {
    const said = saidOfColumn(column);
    const called = Array.isReadonlyArrayNonEmpty(said)
      ? Array.map(said, folded)
      : Array.filter([folded(column)], (name) => !settled.has(name));
    return Array.flatMap(called, (name) =>
      Array.map(
        Array.filter(headed, (one) => one.name === name),
        (one) => ({ ...one, column }),
      ),
    );
  });
  const guessed = columnsBehind(
    file,
    Array.filter(headed, ({ index, name }) => !settled.has(name) && !Array.some(named, (one) => one.index === index)),
    Array.filter(
      known,
      (column) =>
        Array.isReadonlyArrayEmpty(saidOfColumn(column)) && !Array.some(named, (one) => one.column === column),
    ),
  );
  const all = [...named, ...guessed];
  const places = Array.filterMap(known, (column) => {
    const own = Array.filter(all, (one) => one.column === column);
    return Array.isReadonlyArrayNonEmpty(own) ? Result.succeed({ column, own }) : Result.failVoid;
  });
  const twice = Array.filter(places, ({ own }) => Array.dedupe(Array.map(own, Struct.get("name"))).length < own.length);
  const long = Array.findFirst(rows, ({ cells }) => cells.length > headed.length);
  return {
    columns: Array.map(places, Struct.get("column")),
    lines: Array.map(rows, ({ cells, line }) => ({
      line,
      cells: Record.fromEntries(
        Array.filterMap(places, ({ column, own }) => {
          const parts = Array.filter(
            Array.map(own, ({ index }) => asWritten(cells[index] ?? "")),
            (part) => String.isNonEmpty(String.trim(part)),
          );
          return Array.isReadonlyArrayNonEmpty(parts)
            ? Result.succeed([column, Array.join(parts, " ")] as const)
            : Result.failVoid;
        }),
      ),
    })),
    faults: [
      ...Array.map(twice, ({ column }) => problemIn(file, headings.line, column, { _tag: "TwoColumns" })),
      ...Array.map(Option.toArray(long), ({ line }) => problemIn(file, line, null, { _tag: "Unreadable" })),
    ],
    ignored: Array.flatMap(headed, ({ heading, index }) =>
      String.isEmpty(heading) || Array.some(all, (one) => one.index === index) ? [] : [heading],
    ),
    guessed: Array.map(guessed, ({ column, heading }) => ({ column: heading, here: column })),
  } satisfies Sheet;
});

/** Lines by the names of the columns here. A column that no line has is left out. */
export type Lines = ReadonlyArray<Readonly<Record<string, string>>>;

/** Writes a file that `read` can read without being told anything of it. */
export const fileOf = (file: ImportFile, lines: Lines, ...more: ReadonlyArray<string>): Effect.Effect<Uint8Array> => {
  const columns = Array.filter([...columnsOf(file), ...more], (column) =>
    Array.some(lines, (line) => (line[column] ?? "") !== ""),
  );
  return plain([columns, ...Array.map(lines, (line) => Array.map(columns, (column) => line[column] ?? ""))]);
};

const lineName = (file: ImportFile, line: number | string): string => `${file}:${line}`;

/** Which record a line is a part of, with the column that says so. One that names none lacks the first that it could name. */
export const wholeOf = (file: PartFile, cells: Cells) => {
  const columns: Readonly<Record<string, ImportKind>> = partsOf[file];
  const wholes = Array.map(Record.toEntries(columns), ([column, kind]) => ({
    column,
    kind,
    id: String.trim(cells[column] ?? ""),
  }));
  return Option.orElse(
    Array.findFirst(wholes, ({ id }) => String.isNonEmpty(id)),
    () => Array.head(wholes),
  );
};

/**
 * What of the files was refused, as files of their own, so that it can be corrected and taken over later. A record keeps
 * its parts, such as an invoice its lines. Another column says what is wrong with each.
 */
export const refusedIn = Effect.fn("Reading.refusedIn")(function* (
  files: Files,
  plan: ImportPlan,
  { entries }: Pick<ImportReport, "entries">,
  says: (problem: ImportProblem) => string,
) {
  const refused = Array.filter(entries, ({ outcome }) => outcome === "refused");
  const reasons = Array.groupBy(
    Array.flatMap(refused, ({ kind, line, problems }) =>
      Array.map(problems, (problem) => ({
        name: line === null ? lineName(problem.file, problem.line) : lineName(kind, line),
        text: says(problem),
      })),
    ),
    ({ name }) => name,
  );
  const wholes = new Set(Array.map(refused, ({ id, kind }) => lineName(kind, id)));
  const kept = yield* Effect.forEach(
    ImportFile.literals,
    Effect.fnUntraced(function* (file) {
      const bytes = files[file];
      if (bytes === undefined) return [];
      const { lines } = yield* sheetOf(file, bytes, plan);
      const own = Array.flatMap(lines, ({ cells, line }) => {
        const reason = reasons[lineName(file, line)];
        const isPart =
          isPartFile(file) && Option.exists(wholeOf(file, cells), ({ id, kind }) => wholes.has(lineName(kind, id)));
        if (reason === undefined && !isPart) return [];
        return [{ ...cells, problem: Array.join(Array.dedupe(Array.map(reason ?? [], ({ text }) => text)), " ") }];
      });
      return Array.isReadonlyArrayEmpty(own) ? [] : [[file, yield* fileOf(file, own, "problem")] as const];
    }),
  );
  return Record.fromEntries(Array.flatten(kept)) satisfies Files;
});

/** Where a line only says what was paid back, nothing came in. */
const completed = (file: ImportFile, cells: Cells): Cells =>
  file === "payments" && cells["amount"] === undefined && cells["refund"] !== undefined
    ? { ...cells, amount: "0" }
    : cells;

/**
 * Calls the invoices that have no number by their ID, as the system does from which they come. Where others have one, or
 * where it has the number of a proforma, one that was never paid is only a request for payment.
 */
const called = (rows: ReadonlyArray<Row<"invoices">>): ReadonlyArray<Row<"invoices">> => {
  const areNumbered = Array.some(rows, ({ cells }) => cells["number"] !== undefined);
  return Array.map(rows, (row) => {
    if (Result.isFailure(row.read) || row.read.success.number !== undefined) return row;
    const record = row.read.success;
    const { id, proforma = id, status } = record;
    const isRequest = (status === "unpaid" || status === "cancelled") && (areNumbered || record.proforma !== undefined);
    const name = isRequest ? { proforma } : { number: id };
    return { ...row, cells: { ...row.cells, ...name }, read: Result.succeed({ ...record, ...name }) };
  });
};

/** Reads the files. Those that are missing have no records. */
export const read = Effect.fn("Reading.read")(function* (
  files: Files,
  plan: ImportPlan,
  zone: DateTime.TimeZone,
  languages: ReadonlyArray<Language>,
) {
  const schemas = columnsFor({ days: plan.days, decimal: plan.decimal, zone });

  const tableOf = Effect.fnUntraced(function* <File extends ImportFile>(file: File, schema: ColumnsOf<File>) {
    const bytes = files[file];
    const sheet: Sheet =
      bytes === undefined
        ? { columns: [], lines: [], faults: [], ignored: [], guessed: [] }
        : yield* sheetOf(file, bytes, plan);
    const said = saidOf(plan.values, file);
    const meanings = meaningsIn(file, languages);
    /** What a cell means: what the plan says, or what it can only mean. */
    const meaningOf = (cell: string, column: string): string =>
      pipe(
        Record.get(saidOf(said, column), String.trim(cell)),
        Option.orElse(() => Option.flatMap(Record.get(meanings, column), (find) => find(cell))),
        Option.getOrElse(() => cell),
      );
    const decode = Schema.decodeUnknownResult(schema, { errors: "all" });
    const lacking = Array.isReadonlyArrayEmpty(sheet.columns) ? [] : Array.difference(neededIn(file), sheet.columns);
    const rows = Array.map(sheet.lines, ({ cells, line }): Row<File> => {
      const meant = Record.filter(Record.map(cells, meaningOf), Predicate.not(isEmpty));
      return {
        line,
        cells,
        read: Result.mapError(decode(completed(file, meant)), ({ issue }) =>
          Array.map(Array.fromIterable(Problem.ofIssue(issue)), ([path, problem]) =>
            problemIn(file, line, path === "" ? null : path, {
              _tag: "Field",
              problem,
              ...toldOf(file, path, cells[path]),
            }),
          ),
        ),
      };
    });
    const faults = [
      ...sheet.faults,
      ...Array.map(lacking, (column) => problemIn(file, 1, column, { _tag: "NoColumn" })),
    ];
    return { file, rows, columns: sheet.columns, faults, ignored: sheet.ignored, guessed: sheet.guessed };
  });

  const tables = yield* Effect.all({
    currencies: tableOf("currencies", schemas.currencies),
    groups: tableOf("groups", schemas.groups),
    departments: tableOf("departments", schemas.departments),
    statuses: tableOf("statuses", schemas.statuses),
    taxes: tableOf("taxes", schemas.taxes),
    products: tableOf("products", schemas.products),
    options: tableOf("options", schemas.options),
    values: tableOf("values", schemas.values),
    prices: tableOf("prices", schemas.prices),
    fields: tableOf("fields", schemas.fields),
    extensions: tableOf("extensions", schemas.extensions),
    terms: tableOf("terms", schemas.terms),
    fees: tableOf("fees", schemas.fees),
    promotions: tableOf("promotions", schemas.promotions),
    replies: tableOf("replies", schemas.replies),
    announcements: tableOf("announcements", schemas.announcements),
    categories: tableOf("categories", schemas.categories),
    articles: tableOf("articles", schemas.articles),
    downloads: tableOf("downloads", schemas.downloads),
    customers: tableOf("customers", schemas.customers),
    contacts: tableOf("contacts", schemas.contacts),
    methods: tableOf("methods", schemas.methods),
    mandates: tableOf("mandates", schemas.mandates),
    affiliates: tableOf("affiliates", schemas.affiliates),
    services: tableOf("services", schemas.services),
    choices: tableOf("choices", schemas.choices),
    domains: tableOf("domains", schemas.domains),
    invoices: tableOf("invoices", schemas.invoices),
    lines: tableOf("lines", schemas.lines),
    payments: tableOf("payments", schemas.payments),
    quotes: tableOf("quotes", schemas.quotes),
    items: tableOf("items", schemas.items),
    tickets: tableOf("tickets", schemas.tickets),
    messages: tableOf("messages", schemas.messages),
    attachments: tableOf("attachments", schemas.attachments),
    answers: tableOf("answers", schemas.answers),
  });
  const all = Array.map(ImportFile.literals, (file) => tables[file]);
  return {
    tables: {
      currencies: tables.currencies.rows,
      groups: tables.groups.rows,
      departments: tables.departments.rows,
      statuses: tables.statuses.rows,
      taxes: tables.taxes.rows,
      products: tables.products.rows,
      options: tables.options.rows,
      values: tables.values.rows,
      prices: tables.prices.rows,
      fields: tables.fields.rows,
      extensions: tables.extensions.rows,
      terms: tables.terms.rows,
      fees: tables.fees.rows,
      promotions: tables.promotions.rows,
      replies: tables.replies.rows,
      announcements: tables.announcements.rows,
      categories: tables.categories.rows,
      articles: tables.articles.rows,
      downloads: tables.downloads.rows,
      customers: tables.customers.rows,
      contacts: tables.contacts.rows,
      methods: tables.methods.rows,
      mandates: tables.mandates.rows,
      affiliates: tables.affiliates.rows,
      services: tables.services.rows,
      choices: tables.choices.rows,
      domains: tables.domains.rows,
      invoices: called(tables.invoices.rows),
      lines: tables.lines.rows,
      payments: tables.payments.rows,
      quotes: tables.quotes.rows,
      items: tables.items.rows,
      tickets: tables.tickets.rows,
      messages: tables.messages.rows,
      attachments: tables.attachments.rows,
      answers: tables.answers.rows,
    },
    columns: Record.map(tables, ({ columns }) => columns),
    faults: Array.flatMap(all, ({ faults }) => faults),
    ignored: Array.flatMap(all, ({ file, ignored }) => Array.map(ignored, (column) => ({ file, column }))),
    guessed: Array.flatMap(all, ({ file, guessed }) => Array.map(guessed, (one) => ({ file, ...one }))),
  } satisfies Reading;
});
