/**
 * Takes over the records of a provider who has used another system. The files are checked as a whole before anything is
 * written, and then everything is written in one transaction or nothing is. Which record there each one here was is kept,
 * so files can be read again: what came before is left as it is here.
 *
 * Nobody is written to, no account at a panel is touched, and nothing is ordered at a registrar: what is taken over is
 * there already. Only payment providers are spoken to afterwards, which say what they have kept for the customers.
 */
import { and, desc, eq, lt } from "drizzle-orm";
import { Array, Data, Effect, Option, Record, String, Struct } from "effect";

import type { ComparisonOrder, ImportComparison } from "#domain/ImportComparison";
import {
  choiceIn,
  type ImportCount,
  type ImportEntry,
  ImportKind,
  type ImportMode,
  type ImportPlan,
  type ImportReport,
  type ImportView,
  type OriginSearch,
} from "#domain/Imports";
import { oneMore, pageOf } from "#domain/Page";

import { actingAdmin } from "./Actor.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as FormerAddresses from "./FormerAddresses.ts";
import * as Affiliates from "./imports/Affiliates.ts";
import { bring, type Brought } from "./imports/Catalogue.ts";
import * as Comparing from "./imports/Comparing.ts";
import { type Enclosures, type FileOf, unwritten, type Wanted, written } from "./imports/Enclosures.ts";
import { type Ground, originsOf, survey } from "./imports/Ground.ts";
import * as Holdings from "./imports/Holdings.ts";
import * as Methods from "./imports/Methods.ts";
import { money } from "./imports/Money.ts";
import * as People from "./imports/People.ts";
import * as Quotes from "./imports/Quotes.ts";
import { type Files, read, type Reading, type Tables, withColumns } from "./imports/Reading.ts";
import { sumsOf } from "./imports/Sums.ts";
import * as Tickets from "./imports/Tickets.ts";
import { type Judged, remember, write } from "./imports/Writing.ts";
import { throughout } from "./Lease.ts";
import * as Numbers from "./Numbers.ts";
import { audit, Office, operation } from "./Operation.ts";
import { languagesWritten } from "./Wording.ts";

export { names } from "./imports/Ground.ts";
export type { Enclosures } from "./imports/Enclosures.ts";
export type { Files } from "./imports/Reading.ts";

/** What came of an import, and the files that its records have. */
interface Outcome {
  readonly report: ImportReport;
  readonly wanted: ReadonlyArray<Wanted>;
}

/** Ends the transaction of an import that was only tried, or cannot be done, so that nothing of it stays. */
class Tried extends Data.TaggedError("Tried")<Outcome> {}

/** The same for a comparison. */
class Compared extends Data.TaggedError("Compared")<{ readonly comparison: ImportComparison }> {}

/** Judges every record, in the order in which they need each other. */
const judge = Effect.fnUntraced(function* (
  ground: Ground,
  files: Tables,
  source: string,
  brought: Brought,
  fileOf: FileOf,
) {
  const { contacts, customers, users } = yield* People.people(ground, files, brought);
  const methods = yield* Methods.methods(ground, files, customers);
  const bringing = yield* Affiliates.affiliates(ground, files, customers);
  const services = yield* Holdings.services(ground, files, customers, bringing, brought);
  const domains = yield* Holdings.domains(ground, files, customers);
  return {
    users,
    customers,
    contacts,
    methods,
    affiliates: bringing,
    services,
    domains,
    money: yield* money(ground, files, customers, services, domains, source),
    quotes: yield* Quotes.quotes(ground, files, customers),
    conversations: yield* Tickets.tickets(ground, files, customers, services, brought, fileOf),
  } satisfies Judged;
});

const entriesOf = ({
  affiliates,
  contacts,
  conversations,
  customers,
  domains,
  methods,
  money: moneys,
  quotes,
  services,
}: Judged) =>
  Array.flatMap(
    [
      customers,
      contacts,
      methods.methods,
      methods.mandates,
      affiliates,
      services,
      domains,
      moneys.invoices,
      moneys.payments,
      quotes,
      conversations.tickets,
      conversations.messages,
      conversations.attachments,
    ],
    ({ entries }) => entries,
  );

const countsOf = (entries: ReadonlyArray<ImportEntry>): ReadonlyArray<ImportCount> =>
  Array.map(ImportKind.literals, (kind) => {
    const own = Array.filter(entries, (entry) => entry.kind === kind);
    const count = (outcome: ImportEntry["outcome"]) => Array.countBy(own, (entry) => entry.outcome === outcome);
    return { kind, added: count("added"), known: count("known"), changed: count("changed"), refused: count("refused") };
  });

/**
 * What stands in the files where one of a few things belongs, and is none of them. A record is refused for it, or goes
 * without it.
 */
const unassignedIn = (files: Tables, entries: ReadonlyArray<ImportEntry>): ImportReport["unassigned"] => {
  const cells = Record.map(files, (rows) => new Map(Array.map(rows, (row) => [row.line, row.cells])));
  const wrong = Array.flatMap(entries, ({ kind, line: own, problems, remarks }) => [
    ...Array.flatMap(problems, ({ column, fault, file, line }) =>
      fault._tag === "Unassigned" || fault._tag === "Field" ? [{ file, line, column }] : [],
    ),
    ...Array.flatMap(remarks, (remark) =>
      remark._tag === "LeftOut" && own !== null ? [{ file: kind, line: own, column: remark.column }] : [],
    ),
  ]);
  const found = Array.flatMap(wrong, ({ column, file, line }) => {
    if (column === null || Option.isNone(choiceIn(file, column))) return [];
    const value = String.trim(cells[file].get(line)?.[column] ?? "");
    return String.isEmpty(value) ? [] : [{ file, column, value }];
  });
  const each = new Map(Array.map(found, (one) => [`${one.file}.${one.column}.${one.value}`, one]));
  return Array.fromIterable(each.values());
};

/** What of the files can come, and what of them cannot. */
const weigh = Effect.fnUntraced(function* (
  { columns, tables: files }: Pick<Reading, "columns" | "tables">,
  plan: ImportPlan,
  fileOf: FileOf,
) {
  const before = yield* originsOf(plan.source, files);
  const brought = yield* bring(files, before, fileOf);
  const ground = yield* survey(plan, files, before);
  const judged = yield* judge(ground, files, plan.source, brought, fileOf);
  const entries = Array.map([...brought.entries, ...entriesOf(judged)], (entry) => ({
    ...entry,
    problems: Array.map(entry.problems, withColumns(columns)),
  }));
  return { brought, ground, judged, entries, counts: countsOf(entries) };
});

const attempt = Effect.fnUntraced(function* (files: Files, plan: ImportPlan, mode: ImportMode, fileOf: FileOf) {
  const { settings } = yield* Office;
  const { source, timeZone = settings.timeZone } = plan;
  const reading = yield* read(files, plan, timeZone, yield* languagesWritten(settings));
  const { faults, guessed, ignored, tables: rows } = reading;
  const nothing: ImportReport = {
    source,
    ...mode,
    isDone: false,
    id: null,
    faults,
    ignored,
    guessed,
    unassigned: [],
    met: [],
    counts: [],
    sums: [],
    numbers: [],
    entries: [],
  };
  if (Array.isReadonlyArrayNonEmpty(faults)) return { report: nothing, wanted: [] } satisfies Outcome;

  const { brought, counts, entries, ground, judged } = yield* weigh(reading, plan, fileOf);
  const wanted = [
    ...brought.wanted,
    ...Array.map(judged.conversations.attachments.coming, ({ value }) => value.wanted),
  ];
  const met = Array.map(Array.fromIterable(ground.met), ([id, { account, ...meeting }]) => ({
    id,
    ...meeting,
    here: Struct.pick(account, ["id", "name"]),
  }));
  const seen = { ...nothing, counts, entries, met, unassigned: unassignedIn(rows, entries) };
  const isWhole = Array.every(counts, ({ refused }) => refused === 0);
  if (!isWhole && !mode.isPartial && !mode.isTrial) return yield* new Tried({ report: seen, wanted });

  yield* write(judged);
  const numbers = yield* Numbers.follow(
    Array.flatMap(judged.money.invoices.coming, ({ value: { invoice } }) =>
      Array.filter([invoice.number, invoice.proforma], (number) => number !== null),
    ),
  );
  const sums = yield* sumsOf(ground, rows, judged);
  const added = Array.reduce(counts, 0, (sum, count) => sum + count.added);
  const report = { ...seen, sums, numbers };
  if (added === 0) return { report, wanted };
  const id = yield* remember(judged, brought.origins, { source, adminId: yield* actingAdmin, counts, sums });
  yield* FormerAddresses.bring(source, plan.addresses);
  yield* audit({ _tag: "ImportDone", source, added });
  if (!mode.isTrial) return { report: { ...report, isDone: true, id }, wanted };
  yield* Database.use(({ hold }) => hold);
  return yield* new Tried({ report, wanted });
});

/** Whether an import can be done that was tried. */
const isPossible = ({ counts, faults }: ImportReport, { isPartial }: Pick<ImportMode, "isPartial">): boolean =>
  Array.isReadonlyArrayEmpty(faults) && (isPartial || Array.every(counts, ({ refused }) => refused === 0));

/**
 * Takes over what the files say, or only tries to. A trial does everything as in earnest and then takes it back, so the
 * database has its say as well. If something is wrong with any record, nothing is taken over unless that was asked for.
 * What comes beside the tables is written into its stores before, and only once a trial has shown which of it is needed.
 */
export const perform = Effect.fn("Imports.perform")(function* (
  files: Files,
  plan: ImportPlan,
  mode: ImportMode,
  enclosures: Enclosures = new Map(),
) {
  const once = (how: ImportMode, fileOf: FileOf) =>
    operation(attempt(files, plan, how, fileOf)).pipe(
      Effect.catchTag("Tried", ({ report, wanted }): Effect.Effect<Outcome> => Effect.succeed({ report, wanted })),
    );
  const unread = unwritten(enclosures);
  if (mode.isTrial || enclosures.size === 0) return (yield* once(mode, unread)).report;
  const { report: tried, wanted } = yield* once({ ...mode, isTrial: true }, unread);
  if (!isPossible(tried, mode)) return { ...tried, isTrial: false };
  const { report } = yield* written(wanted, enclosures, (fileOf) => once(mode, fileOf));
  return report;
}, throughout("import"));

/** What an invoice has nothing to do with. */
const beside = [
  "replies",
  "announcements",
  "categories",
  "articles",
  "downloads",
  "methods",
  "mandates",
  "quotes",
  "items",
  "tickets",
  "messages",
  "attachments",
  "answers",
] as const;

const laid = Effect.fnUntraced(function* (files: Files, later: Files, { days, plan }: ComparisonOrder) {
  const { settings } = yield* Office;
  const languages = yield* languagesWritten(settings);
  const readAll = (some: Files) => read(some, plan, plan.timeZone ?? settings.timeZone, languages);
  const first = yield* readAll(Struct.omit(files, beside));
  const { faults: laterFaults, tables: second } = yield* readAll(Struct.pick(later, ["invoices", "lines"]));
  const nothing: ImportComparison = {
    source: plan.source,
    ...days,
    faults: first.faults,
    laterFaults,
    refused: 0,
    equal: 0,
    shifts: [],
    others: 0,
    sums: [],
    differences: [],
  };
  if (first.faults.length + laterFaults.length > 0) return nothing;
  const { counts, judged } = yield* weigh(first, plan, unwritten(new Map()));
  yield* write(judged);
  const found = yield* Comparing.compared(first.tables, second, judged, days);
  const refused = Array.reduce(counts, 0, (sum, count) => sum + count.refused);
  return yield* new Compared({ comparison: { ...nothing, refused, ...found } });
});

/**
 * Lets wsctl invoice some days for the customers of another system, and lays that beside what the other system has invoiced
 * in them. The first files have everything as it was before these days, and the later ones the invoices since. All of it is
 * undone.
 */
export const compare = Effect.fn("Imports.compare")(function* (files: Files, later: Files, order: ComparisonOrder) {
  return yield* operation(Comparing.onDay(order.days.from)(laid(files, later, order))).pipe(
    Effect.catchTag("Compared", ({ comparison }) => Effect.succeed(comparison)),
  );
}, throughout("import"));

/** The imports that were done, the newest first. */
export const list = Effect.gen(function* () {
  const { read: from } = yield* Database;
  const found = yield* from.query.imports.findMany({
    with: { admin: { columns: { id: true, name: true } } },
    orderBy: { id: "desc" },
  });
  return Array.map(found, (done): ImportView => Struct.omit(done, ["adminId"]));
}).pipe(Effect.withSpan("Imports.list"));

/** Where records here came from, the newest record first. */
export const origins = Effect.fn("Imports.origins")(function* ({
  before,
  importId,
  kind,
  limit,
  record,
}: OriginSearch) {
  const { read: from } = yield* Database;
  const { origins: table } = tables;
  const found = yield* from
    .select({
      source: table.source,
      kind: table.kind,
      id: table.foreignId,
      record: table.recordId,
      importId: table.importId,
    })
    .from(table)
    .where(
      and(
        importId === undefined ? undefined : eq(table.importId, importId),
        kind === undefined ? undefined : eq(table.kind, kind),
        record === undefined ? undefined : eq(table.recordId, record),
        before === undefined ? undefined : lt(table.recordId, before),
      ),
    )
    .orderBy(desc(table.recordId))
    .limit(oneMore({ limit }));
  const { entries, next } = pageOf(
    Array.map(found, (origin) => ({ id: origin.record, origin })),
    { limit },
  );
  return { entries: Array.map(entries, Struct.get("origin")), next };
});
