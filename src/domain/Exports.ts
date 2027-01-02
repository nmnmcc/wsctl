/**
 * Tables that staff put together for their own spreadsheets: a kind of record,
 * the columns they want and up to five filters, kept under a name to be run
 * again. Each kind is described once here, by its columns and what is in them;
 * the form, the query and the file follow from that.
 */
import { Array, Option, Predicate, Record, Schema, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { Cycle } from "./Cycle.ts";
import { DisputeCause, DisputeState } from "./Disputes.ts";
import { ExportId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { type ModuleKind, ModuleName, type NamedModules } from "./Modules.ts";
import { neededTo, OwnPermission, type Permission } from "./Permission.ts";
import type { Problem } from "./Problem.ts";
import { Cell, type CellKind } from "./Reports.ts";
import { CountryCode, Line } from "./Text.ts";
import {
  CorrectionKind,
  CustomerStatus,
  DomainStatus,
  InvoiceStatus,
  NewsChoice,
  OrderStatus,
  QuoteStage,
  ServiceStatus,
} from "./Vocabulary.ts";

/** What can be asked of a column, by what is in it. */
const asked = {
  Text: "words",
  Domain: "words",
  Count: "number",
  Decimal: "number",
  Money: "number",
  Day: "day",
  Country: "choice",
  Language: "choice",
  Answer: "choice",
  NewsChoice: "choice",
  CustomerStatus: "choice",
  ServiceStatus: "choice",
  DomainStatus: "choice",
  InvoiceStatus: "choice",
  Document: "choice",
  OrderStatus: "choice",
  QuoteStage: "choice",
  DisputeState: "choice",
  DisputeCause: "choice",
  Cycle: "choice",
  Gateway: "choice",
  Registrar: "choice",
} as const satisfies Partial<Record<CellKind, string>>;

/** What a column can hold. Every one of them can be filtered. */
export type Filterable = keyof typeof asked;

/** The values among which a filter chooses. A country is any of them. */
const choices: Partial<Record<Filterable, ReadonlyArray<string>>> = {
  Answer: ["true", "false"],
  NewsChoice: NewsChoice.literals,
  CustomerStatus: CustomerStatus.literals,
  ServiceStatus: ServiceStatus.literals,
  DomainStatus: DomainStatus.literals,
  InvoiceStatus: InvoiceStatus.literals,
  Document: CorrectionKind.literals,
  OrderStatus: OrderStatus.literals,
  QuoteStage: QuoteStage.literals,
  DisputeState: DisputeState.literals,
  DisputeCause: DisputeCause.literals,
  Cycle: Cycle.literals,
};

const named = (modules: NamedModules, kind: ModuleKind) =>
  Array.filter(Record.keys(modules), (name) => modules[name]?.kind === kind);

/**
 * The values among which a filter of a column chooses, unless it is a country
 * or nothing to choose. The payment providers and registrars are those that
 * were set up.
 */
export const choicesOf = (kind: Filterable, modules: NamedModules): ReadonlyArray<string> => {
  if (kind === "Gateway") return named(modules, "gateway");
  if (kind === "Registrar") return named(modules, "registrar");
  return choices[kind] ?? [];
};

export const tests = {
  words: ["contains"],
  number: ["atLeast", "atMost"],
  day: ["from", "until", "last", "next"],
  choice: ["is"],
} as const;

/** The tests of a day against a fixed one, and against today, so that an export that is kept finds what is new. */
const FixedDay = Schema.Literals(tests.day).pick(["from", "until"]);
const DaysAround = Schema.Literals(tests.day).pick(["last", "next"]);
const Span = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3650 }));

/** What sort of value a filter of a column of some kind asks for. */
export const askedOf = (kind: Filterable) => asked[kind];

/** What a filter can ask of a column of some kind. */
export const testsOf = (kind: Filterable): ReadonlyArray<Filter["test"]> => tests[asked[kind]];

/** Every kind of record that can be exported, with its columns in their order. */
export const kinds = {
  customers: {
    customer: "Text",
    company: "Text",
    email: "Text",
    phone: "Text",
    country: "Country",
    language: "Language",
    group: "Text",
    vatNumber: "Text",
    status: "CustomerStatus",
    currency: "Text",
    credit: "Money",
    marketing: "NewsChoice",
    registeredOn: "Day",
    lastSignIn: "Day",
    reading: "Text",
  },
  /** Those who sign in on the side of customers, and into which open accounts. */
  users: {
    person: "Text",
    email: "Text",
    confirmed: "Answer",
    language: "Language",
    ownAccounts: "Text",
    otherAccounts: "Text",
    password: "Answer",
    passkey: "Answer",
    signInServices: "Text",
    twoStep: "Answer",
    registeredOn: "Day",
    lastSignIn: "Day",
  },
  domains: {
    domain: "Domain",
    customer: "Text",
    email: "Text",
    status: "DomainStatus",
    registrar: "Registrar",
    registeredOn: "Day",
    expiresOn: "Day",
    nextDue: "Day",
    autoRenew: "Answer",
    currency: "Text",
    recurring: "Money",
  },
  invoices: {
    number: "Text",
    customer: "Text",
    email: "Text",
    country: "Country",
    vatNumber: "Text",
    proforma: "Answer",
    past: "Answer",
    status: "InvoiceStatus",
    issuedOn: "Day",
    dueOn: "Day",
    paidOn: "Day",
    currency: "Text",
    subtotal: "Money",
    taxes: "Money",
    total: "Money",
    adjusted: "Money",
    paid: "Money",
    balance: "Money",
  },
  /** What each invoice and each debit note charges for, a row for each line. */
  lines: {
    number: "Text",
    note: "Text",
    customer: "Text",
    email: "Text",
    proforma: "Answer",
    past: "Answer",
    status: "InvoiceStatus",
    issuedOn: "Day",
    description: "Text",
    periodStart: "Day",
    periodEnd: "Day",
    taxed: "Answer",
    currency: "Text",
    amount: "Money",
    credited: "Money",
  },
  /** Credit and debit notes. The amounts of credit notes are negative, so that they add up with those of invoices. */
  corrections: {
    number: "Text",
    kind: "Document",
    invoice: "Text",
    customer: "Text",
    email: "Text",
    country: "Country",
    vatNumber: "Text",
    issuedOn: "Day",
    reason: "Text",
    currency: "Text",
    subtotal: "Money",
    taxes: "Money",
    total: "Money",
  },
  orders: {
    number: "Text",
    customer: "Text",
    email: "Text",
    status: "OrderStatus",
    placedOn: "Day",
    code: "Text",
    invoice: "Text",
    currency: "Text",
    total: "Money",
  },
  quotes: {
    number: "Text",
    subject: "Text",
    customer: "Text",
    email: "Text",
    stage: "QuoteStage",
    writtenOn: "Day",
    validUntil: "Day",
    invoice: "Text",
    currency: "Text",
    subtotal: "Money",
  },
  billables: {
    description: "Text",
    customer: "Text",
    email: "Text",
    writtenOn: "Day",
    doneOn: "Day",
    hours: "Decimal",
    taxed: "Answer",
    invoice: "Text",
    currency: "Text",
    amount: "Money",
  },
  /** What the operator itself has paid. */
  expenses: {
    paidOn: "Day",
    supplier: "Text",
    description: "Text",
    reference: "Text",
    account: "Text",
    gateway: "Gateway",
    currency: "Text",
    tax: "Money",
    amount: "Money",
  },
  /** What affiliates have earned. The customer is the affiliate. */
  commissions: {
    customer: "Text",
    email: "Text",
    code: "Text",
    product: "Text",
    domain: "Domain",
    invoice: "Text",
    writtenOn: "Day",
    maturesOn: "Day",
    reversed: "Answer",
    currency: "Text",
    amount: "Money",
  },
  services: {
    product: "Text",
    quantity: "Count",
    domain: "Domain",
    customer: "Text",
    email: "Text",
    status: "ServiceStatus",
    server: "Text",
    cycle: "Cycle",
    currency: "Text",
    recurring: "Money",
    registeredOn: "Day",
    nextDue: "Day",
    endsOn: "Day",
  },
  transactions: {
    day: "Day",
    customer: "Text",
    email: "Text",
    invoice: "Text",
    gateway: "Gateway",
    reference: "Text",
    currency: "Text",
    amount: "Money",
    fee: "Money",
    past: "Answer",
  },
  disputes: {
    reference: "Text",
    customer: "Text",
    email: "Text",
    invoice: "Text",
    gateway: "Gateway",
    disputeCause: "DisputeCause",
    /** In the words of the provider. */
    reported: "Text",
    status: "DisputeState",
    openedOn: "Day",
    respondBy: "Day",
    answeredOn: "Day",
    currency: "Text",
    amount: "Money",
    fee: "Money",
  },
} as const satisfies Readonly<Record<string, Readonly<Record<string, Filterable>>>>;

export const ExportKind = Schema.Literals(Struct.keys(kinds));
export type ExportKind = typeof ExportKind.Type;

/** What people can be in that staff take as a file: what is exported, and further lists that have a file of their own. */
export const TakenList = Schema.Literals([
  ...ExportKind.literals,
  /** To whom commission is transferred, and to which bank account. */
  "transfers",
  /** Whom a campaign is for, and what became of the mail to each. */
  "recipients",
  /** Whom wsctl told of the expiry of a domain. */
  "notices",
  /** What staff have to do. */
  "queue",
  "log",
  "books",
]);
export type TakenList = typeof TakenList.Type;

/** The part of wsctl that the records of a kind belong to. */
const parts = {
  customers: "customers",
  users: "customers.export",
  domains: "services",
  invoices: "billing",
  lines: "billing",
  corrections: "billing",
  orders: "orders",
  quotes: "billing",
  billables: "billing",
  expenses: "billing",
  commissions: "billing",
  services: "services",
  transactions: "billing",
  disputes: "billing",
} as const satisfies Readonly<Record<ExportKind, Permission>>;

/** Whoever may see the records of a kind may download their exports, and nobody else, as an export holds them all. */
export const neededFor: Readonly<Record<ExportKind, Permission>> = { ...parts, disputes: "billing.disputes" };

/**
 * What somebody needs to take a list away with a file, whatever else the file is about. What is to do is different for
 * each, and has only what they may see anyway.
 */
export const neededToTake: Readonly<Record<TakenList, Permission | null>> = {
  ...neededFor,
  // It has whole numbers of bank accounts.
  transfers: "billing.change",
  recipients: "customers",
  notices: "services",
  queue: null,
  log: "logs",
  books: "billing",
};

/** What somebody has to be allowed to see for what an export tells, also of those that it leaves out. */
export const needsOfExport = ({
  columns,
  filters,
  kind,
}: Pick<ExportInput, "columns" | "filters" | "kind">): Array.NonEmptyReadonlyArray<Permission> =>
  kind === "customers" && Array.contains([...columns, ...Array.map(filters, ({ column }) => column)], "credit")
    ? [neededFor[kind], "billing"]
    : [neededFor[kind]];

/** Exports are kept for everyone, so that to make, change or remove one is to change what belongs to its part. */
export const changingOf = (kind: ExportKind): Permission =>
  neededTo<Permission>(OwnPermission.literals, "POST", parts[kind]);

/** The kinds of which someone may make exports, by what they may do. */
export const kindsFor = (may: (needed: Permission) => boolean): ReadonlyArray<ExportKind> =>
  Array.filter(ExportKind.literals, (kind) => may(neededFor[kind]) && may(changingOf(kind)));

/** The columns of a kind, and of all of them if none is named. */
export type ExportColumn<Kind extends ExportKind = ExportKind> = {
  readonly [K in Kind]: keyof (typeof kinds)[K];
}[Kind];

const unknown: Problem = { _tag: "Unknown" };

const columnSets: ReadonlyArray<Readonly<Record<string, Filterable>>> = Record.values(kinds);

const isExportColumn = (name: string): name is ExportColumn =>
  Array.some(columnSets, (columns) => Predicate.hasProperty(columns, name));

/** A column of any kind. Whether it belongs to the kind is told by the export. */
export const ExportColumn = Schema.String.pipe(
  Schema.refine(isExportColumn, { expected: "a column", problem: unknown }),
);

const columnSetOf = (kind: ExportKind): Readonly<Record<string, Filterable>> => kinds[kind];

/** What is in a column of a kind of record, if the kind has it. */
export const columnOf = (kind: ExportKind, column: string): Option.Option<Filterable> =>
  Record.get(columnSetOf(kind), column);

/** The columns of a kind in their order, with what is in them. */
export const columnsIn = (kind: ExportKind): ReadonlyArray<readonly [ExportColumn, Filterable]> =>
  Array.filter(Record.toEntries(columnSetOf(kind)), (entry): entry is [ExportColumn, Filterable] =>
    isExportColumn(entry[0]),
  );

/** Some columns of a kind with what is in them, in the order in which they were chosen. */
export const columnsOf = (
  kind: ExportKind,
  chosen: ReadonlyArray<ExportColumn>,
): ReadonlyArray<readonly [ExportColumn, Filterable]> =>
  Array.getSomes(
    Array.map(chosen, (column) => Option.map(columnOf(kind, column), (filterable) => [column, filterable] as const)),
  );

/** At most so many filters, as more are hardly ever wanted and a long form helps nobody. */
export const mostFilters = 5;

/** A filter chooses among what the column can hold; whether the column belongs to the kind is told by the export. */
export const Filter = Schema.Union([
  Schema.Struct({ column: ExportColumn, test: Schema.Literal("contains"), value: Line }),
  /** Any of these. */
  Schema.Struct({
    column: ExportColumn,
    test: Schema.Literal("is"),
    value: Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isMaxLength(250), Schema.isUnique()),
  }),
  Schema.Struct({ column: ExportColumn, test: Schema.Literals(tests.number), value: Schema.Finite }),
  Schema.Struct({ column: ExportColumn, test: FixedDay, value: CalendarDate }),
  /** Today and so many days before it, or after it. */
  Schema.Struct({ column: ExportColumn, test: DaysAround, value: Span }),
]);
export type Filter = typeof Filter.Type;

const isCountry = Schema.is(CountryCode);
const isLanguage = Schema.is(Language);
const isName = Schema.is(ModuleName);

/** Whether a filter may choose a value. Languages, payment providers and registrars come and go with plugins, so any name may be one. */
const isChoice = (filterable: Filterable, value: string) =>
  filterable === "Country"
    ? isCountry(value)
    : filterable === "Language"
      ? isLanguage(value)
      : filterable === "Gateway" || filterable === "Registrar"
        ? isName(value)
        : Array.contains(choices[filterable] ?? [], value);

/** Whether a filter asks what the column can answer. */
const fits = (kind: ExportKind, { column, test, value }: Filter): boolean =>
  Option.exists(
    columnOf(kind, column),
    (filterable) =>
      Array.contains(testsOf(filterable), test) &&
      (test !== "is" || Array.every(value, (one) => isChoice(filterable, one))),
  );

const wanted = {
  kind: ExportKind,
  /** In the order in which they stand in the file. */
  columns: Schema.Array(ExportColumn).check(Schema.isMinLength(1), Schema.isUnique()),
  filters: Schema.Array(Filter).check(Schema.isMaxLength(mostFilters)),
};
interface Wanted extends Schema.Struct.Type<typeof wanted> {}

/** Columns and filters belong to the kind. */
const ofItsKind = [
  Schema.makeFilter<Wanted>(
    ({ columns, kind }) =>
      Array.every(columns, (column) => Option.isSome(columnOf(kind, column))) || {
        path: ["columns"],
        issue: "only columns of the kind",
      },
    { expected: "only columns of the kind", problem: unknown },
  ),
  Schema.makeFilter<Wanted>(
    ({ filters, kind }) =>
      Array.every(filters, (filter) => fits(kind, filter)) || {
        path: ["filters"],
        issue: "filters that the columns of the kind can answer",
      },
    { expected: "filters that the columns of the kind can answer", problem: unknown },
  ),
] as const;

/** What an export finds. */
export const ExportContents = Schema.Struct(wanted).check(...ofItsKind);
export type ExportContents = typeof ExportContents.Type;

export const ExportInput = Schema.Struct({ name: Line, ...wanted }).check(...ofItsKind);
export type ExportInput = typeof ExportInput.Type;

export const ExportView = Schema.Struct({
  ...ExportInput.fields,
  id: ExportId,
  /** When somebody took its file last, and the name of the administrator, unless that one is gone. */
  downloaded: Schema.NullOr(Schema.Struct({ at: Schema.DateTimeUtc, by: Schema.NullOr(Schema.String) })),
});
export type ExportView = typeof ExportView.Type;

/** So many rows are shown of what an export would have. */
export const previewedRows = 6;

export const ExportPreview = Schema.Struct({
  columns: wanted.columns,
  /** The first ones, each with its cells in the order of the columns. */
  rows: Schema.Array(Schema.Array(Cell)),
  /** How many the file would have. */
  count: Schema.Int,
});
export type ExportPreview = typeof ExportPreview.Type;

/** How many rows the file of an export has now. */
export const ExportFigure = Schema.Struct({ id: ExportId, count: Schema.Int });
export type ExportFigure = typeof ExportFigure.Type;
