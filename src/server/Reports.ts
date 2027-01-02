/** Reports about the business as tables and as files, and the numbers that the staff see first. */
import {
  and,
  between,
  eq,
  isNotNull,
  isNull,
  lt,
  lte,
  notExists,
  or,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { Array, DateTime, Effect, HashMap, Match, Option, Record, Schema, Stream, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { NotFound } from "#domain/Errors";
import type { InvoiceId } from "#domain/Ids";
import { convert, type Money, type Quoted } from "#domain/Money";
import {
  Cell,
  type CellKind,
  type AnyReport,
  canBeOf,
  type ColumnName,
  type Earned,
  type Income,
  isOwn,
  type Layout,
  layoutOf as ownLayoutOf,
  mostRows,
  type Overview,
  type PluginReportName,
  type ReportChoices,
  type ReportFilter,
  type ReportName,
  reports,
  type ReportView,
  scopeIn,
  type ScopeName,
  scopesOf,
  tallies,
  type Tally,
  type TalliedReport,
  totals,
} from "#domain/Reports";
import { companyCountry } from "#domain/Settings";
import { type SpanFilter, spanOf } from "#domain/Spans";
import type { CountryCode } from "#domain/Text";
import type { Translated } from "#domain/Translated";
import { describing } from "#localization/Reports";

import * as Ahead from "./Ahead.ts";
import { encode } from "./Csv.ts";
import * as Currencies from "./Currencies.ts";
import * as DailyHistory from "./DailyHistory.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import { audit, Office, officeWording } from "./Operation.ts";
import { isToCheck } from "./OrderStates.ts";
import * as PluginReports from "./PluginReports.ts";
import { queryOf, type Question } from "./ReportQueries.ts";
import { permitted } from "./Staff.ts";
import * as Taxes from "./Taxes.ts";
import { type Reads, type Wording, wordingFor } from "./Wording.ts";
import { converted as convertedThen, worths } from "./Worths.ts";

/** Reports that say what customers pay again and again. */
const ofRecurring: ReadonlyArray<ReportName> = [
  "recurring",
  "recurring_months",
  "recurring_changes",
  "recurring_planned",
  "forecast",
  "leaving",
  "servers",
  "server_products",
];

/** What a report is asked: its days, and what they mean here. */
export const questionOf = Effect.fnUntraced(function* (name: ReportName, filter: ReportFilter) {
  const { settings, today } = yield* Office;
  return {
    ...spanOf(filter, today, reports[name].span ?? undefined),
    today,
    zone: DateTime.zoneToString(settings.timeZone),
    language: settings.language,
    areDomainsTaxed: settings.taxDomains,
    relieved: Array.contains(ofRecurring, name) ? yield* Taxes.relieved : [],
    scope: scopeIn(filter),
  } satisfies Question;
});

const Row = Schema.Struct({ cells: Schema.Array(Schema.Json) });
const decodeRow = Schema.decodeUnknownEffect(Row);
const decodeCells = Schema.decodeUnknownEffect(Schema.toCodecJson(Schema.Array(Cell)));

/**
 * Rows one after the other, each with its cells in the order of the columns.
 * `kinds` has the names of the columns and what is in them, `values` how the
 * database computes each by its name, and `from` where the rows come from.
 */
export const tableOf = Effect.fnUntraced(function* (
  kinds: ReadonlyArray<readonly [string, CellKind]>,
  values: Readonly<Record<string, SQLWrapper>>,
  from: SQL,
  given?: SQL,
) {
  const { stream } = yield* Database;
  const selected = Array.getSomes(Array.map(kinds, ([column]) => Record.get(values, column)));
  const prefix = given === undefined ? sql`` : sql`with ${given} `;
  return stream(sql`${prefix}select jsonb_build_array(${sql.join(selected, sql`, `)}) as cells ${from}`).pipe(
    Stream.mapEffect((row) =>
      decodeRow(row).pipe(
        Effect.flatMap(({ cells }) =>
          decodeCells(
            Array.zipWith(cells, kinds, (value, [, _tag]) => (value === null ? { _tag: "Nothing" } : { _tag, value })),
          ),
        ),
        Effect.orDie,
      ),
    ),
  );
});

const invoiceIn = (row: ReadonlyArray<Cell>): Option.Option<InvoiceId> =>
  Option.flatMap(Array.head(row), (cell) =>
    cell._tag === "Record" && cell.value.about?._tag === "Invoice" ? Option.some(cell.value.about.id) : Option.none(),
  );

/** Unpaid invoices, whose last two cells say what the daily work does next about each and when. */
const withNext = Effect.fnUntraced(function* <E, R>(rows: Stream.Stream<ReadonlyArray<Cell>, E, R>) {
  const services = yield* Effect.context<Effect.Services<ReturnType<typeof Ahead.of>>>();
  return rows.pipe(
    Stream.grouped(100),
    Stream.mapEffect((some) =>
      Effect.map(Ahead.of(Array.getSomes(Array.map(some, invoiceIn))), (ahead) =>
        Array.map(some, (row): ReadonlyArray<Cell> =>
          Option.match(
            invoiceIn(row).pipe(
              Option.flatMap((id) => HashMap.get(ahead, id)),
              Option.flatMap(({ next }) => Option.fromNullOr(next)),
            ),
            {
              onNone: () => row,
              onSome: ({ on, step }) => [
                ...Array.dropRight(row, 2),
                Cell.make({ _tag: "Day", value: on }),
                Cell.make({ _tag: "PursuitStep", value: step }),
              ],
            },
          ),
        ),
      ),
    ),
    Stream.flattenIterable,
    Stream.provideContext(services),
  );
});

const ownRows = Effect.fnUntraced(function* (name: ReportName, filter: ReportFilter) {
  const { columns, from, given } = queryOf(name, yield* questionOf(name, filter));
  const kinds: Readonly<Record<string, CellKind>> = reports[name].columns;
  const rows = yield* tableOf(Record.toEntries(kinds), columns, from, given);
  return name === "unpaid_invoices" ? yield* withNext(rows) : rows;
});

/** What is known of a report before somebody asks for it. One of a plugin is there as long as that is on. */
export const layoutOf = (name: AnyReport) =>
  isOwn(name) ? Effect.succeed(ownLayoutOf(name)) : Effect.map(PluginReports.layoutOf(name), (view): Layout => view);

/** The days that a report is about, and its rows. */
const opened = Effect.fnUntraced(function* (name: AnyReport, filter: ReportFilter) {
  if (!canBeOf(name, scopeIn(filter))) return yield* refuse("report_not_divided");
  const { span } = yield* layoutOf(name);
  const { today } = yield* Office;
  const days = spanOf(filter, today, span ?? undefined);
  return {
    days,
    period: span === null ? null : days,
    rows: isOwn(name) ? yield* ownRows(name, filter) : yield* PluginReports.rowsOf(name, days),
  };
});

/** How reports are described in some words. */
export const describedIn = ({ messages, translate }: Wording) =>
  Effect.map(PluginReports.views, (brought) => describing(messages.report, brought, translate));

/** A report with as many rows as a page can show. */
export const view = Effect.fn("Reports.view")(function* (name: AnyReport, filter: ReportFilter) {
  const { period, rows: all } = yield* opened(name, filter);
  const rows = yield* Stream.runCollect(Stream.take(all, mostRows + 1));
  return {
    name,
    period,
    rows: Array.take(rows, mostRows),
    isComplete: rows.length <= mostRows,
  } satisfies ReportView;
});

/** What there is to narrow a report by, in the order in which people look for it. */
export const choices = Effect.fn("Reports.choices")(function* (name: AnyReport) {
  const { read } = yield* Database;
  const has = (scope: ScopeName) => Array.contains(scopesOf(name), scope);
  const { customerGroups, customers, products, servers } = tables;
  const country = sql<CountryCode>`${customers.address} ->> 'country'`;
  return {
    ...(has("group") && {
      group: yield* read
        .select({ id: customerGroups.id, name: customerGroups.name })
        .from(customerGroups)
        .orderBy(customerGroups.name),
    }),
    ...(has("country") && {
      country: Array.map(
        yield* read.selectDistinct({ country }).from(customers).where(isNotNull(country)),
        Struct.get("country"),
      ),
    }),
    ...(has("product") && {
      product: yield* read
        .select({ id: products.id, name: products.name })
        .from(products)
        .orderBy(products.position, products.id),
    }),
    ...(has("server") && {
      server: yield* read
        .select({ id: servers.id, name: servers.name })
        .from(servers)
        .orderBy(servers.name, servers.id),
    }),
  } satisfies ReportChoices;
});

/** What the file of a report is called. No system of files takes every sign that a name may have. */
export const fileNameOf = (name: AnyReport): string => String.replace(":", "-")(name);

/** A report as a file for the spreadsheet of its reader, with all rows. Staff write numbers like the country they work in. */
export const file = Effect.fn("Reports.file")(function* (
  name: AnyReport,
  filter: ReportFilter,
  { language, timeZone }: Omit<Reads, "region">,
) {
  const { settings } = yield* Office;
  const { days, rows } = yield* opened(name, filter);
  const wording = yield* wordingFor({ language, timeZone, region: companyCountry(settings) }, settings);
  const { columns } = (yield* describedIn(wording))(name);
  return {
    name: `${fileNameOf(name)}-${days.until}.csv`,
    type: "text/csv; charset=utf-8",
    content: encode(Array.map(columns, Struct.get("label")), rows, wording, yield* Modules.named),
  };
});

/** Writes into the log that somebody takes the file of a report. */
export const noteFile = Effect.fn("Reports.noteFile")(function* (name: AnyReport) {
  const described = yield* describedIn(yield* officeWording);
  yield* audit({ _tag: "ReportDownloaded", report: described(name).title });
});

/** What the rows of a report are taken together by, and of which kind the number is that comes out. */
const counted = (tally: Tally, valueOf: (column: ColumnName) => SQL, kindOf: (column: ColumnName) => CellKind) =>
  Match.value(tally).pipe(
    Match.withReturnType<{
      readonly value: SQL;
      readonly number: SQL;
      readonly kind: CellKind;
      readonly each?: SQL;
    }>(),
    Match.discriminatorsExhaustive("by")({
      rows: () => ({ value: sql`1`, number: sql`count(*)`, kind: "Count" }),
      // Whoever has not answered has given no kind of answer.
      kinds: ({ of }) => ({
        value: valueOf(of),
        number: sql`count(distinct value) filter (where to_jsonb(value) ->> '_tag' is distinct from 'None')`,
        kind: "Count",
      }),
      sum: ({ of }) => ({
        value: sql.join(Array.map(of, valueOf), sql` + `),
        number: sql`coalesce(sum(value), 0)`,
        kind: kindOf(of[0]),
      }),
      most: ({ of }) => ({ value: valueOf(of), number: sql`max(value)`, kind: kindOf(of) }),
      mean: ({ each, of }) => ({
        value: valueOf(of),
        each: valueOf(each),
        number: sql`round(sum(value * each) / nullif(sum(each) filter (where value is not null), 0), 1)`,
        kind: kindOf(of),
      }),
    }),
  );

/**
 * What the rows of a report come to by a tally, computed by the database: one number, or if it is money, one for each
 * currency, and none at all for those of which nobody knows how much they are.
 */
const tallied = Effect.fnUntraced(function* (name: ReportName, tally: Tally, filter: ReportFilter) {
  const { columns, from, given } = queryOf(name, yield* questionOf(name, filter));
  const values: Readonly<Record<string, SQLWrapper>> = columns;
  const kinds: Readonly<Record<string, CellKind>> = reports[name].columns;
  const {
    each = sql`1`,
    kind,
    number,
    value,
  } = counted(
    tally,
    (column) => sql`${values[column]}`,
    (column) => kinds[column] ?? "Count",
  );
  const rows = sql`from (select ${value} as value, ${each} as each ${from}) as counted`;
  const found = (figure: SQL, all: SQL) =>
    Effect.map(Effect.flatMap(tableOf([["figure", kind]], { figure }, all, given), Stream.runCollect), Array.flatten);
  if (kind !== "Money") return { isMoney: false, cells: yield* found(number, rows) };
  const currency = sql`value -> 'currency'`;
  const amount = sql`(value ->> 'amount')::bigint`;
  const inCurrency = sql`case when ${currency} is not null then jsonb_build_object(
    'currency', ${currency}, 'amount', ${tally.by === "most" ? sql`max(${amount})` : sql`sum(${amount})`}
  ) end`;
  return { isMoney: true, cells: yield* found(inCurrency, sql`${rows} group by ${currency}`) };
});

/** The currency of the operator, and what money in any currency is worth in it by now. */
export const inOwn = Effect.gen(function* () {
  const own = yield* Currencies.standard;
  const all = yield* Currencies.list;
  const convertedOf = ({ amount, currency }: Money): Amount.Amount =>
    Option.match(
      Array.findFirst(all, ({ code }) => code === currency.code),
      { onNone: () => amount, onSome: (quoted) => convert(amount, quoted, own) },
    );
  return { own: Struct.pick(own, ["code", "decimals"]), convertedOf };
});

/** One number for all that a report has. */
const figureOf = Effect.fnUntraced(function* (name: TalliedReport) {
  const tally: Tally = tallies[name];
  const { cells, isMoney } = yield* tallied(name, tally, {});
  if (!isMoney) return Option.getOrElse(Array.head(cells), (): Cell => ({ _tag: "Nothing" }));
  const amounts = Array.filter(cells, Cell.guards.Money);
  // There are rows, and none of them says how much: the costs of no server are known.
  if (amounts.length === 0 && cells.length > 0) return { _tag: "Nothing" } satisfies Cell;
  const { convertedOf, own } = yield* inOwn;
  const converted = Array.map(amounts, ({ value }) => convertedOf(value));
  return {
    _tag: "Money",
    value: {
      amount: tally.by === "most" ? Amount.Amount.make(Math.max(0, ...converted)) : Amount.sumAll(converted),
      currency: own,
    },
  } satisfies Cell;
});

/** What each of some reports comes to in the time that it is about unless somebody asks for another. */
export const figures = Effect.fn("Reports.figures")(function* (names: ReadonlyArray<TalliedReport>) {
  return yield* Effect.forEach(names, (name) => Effect.map(figureOf(name), (value) => ({ name, value })), {
    concurrency: 3,
  });
});

/** What a column adds up to, in each currency if it holds money. Without a column it is the number of rows. */
export interface Sum {
  readonly column: string | null;
  readonly cells: ReadonlyArray<Cell>;
}

export const sumIn = (column: string | null, cells: ReadonlyArray<Cell>): Sum => ({ column, cells });

/** Nothing yet of what can be added up, in the currency of the operator if it is money. */
const noneOf = (kind: CellKind | undefined) =>
  kind === "Money"
    ? Effect.map(Currencies.standard, (own) =>
        Cell.make({ _tag: "Money", value: { amount: Amount.zero, currency: Struct.pick(own, ["code", "decimals"]) } }),
      )
    : Effect.succeed(Cell.make({ _tag: kind === "Decimal" ? "Decimal" : "Count", value: 0 }));

/** Both together, if they are of one kind and one currency. */
const plus = (one: Cell, other: Cell): Option.Option<Cell> => {
  if (one._tag === "Count" && other._tag === "Count") {
    return Option.some({ _tag: "Count", value: one.value + other.value });
  }
  if (one._tag === "Decimal" && other._tag === "Decimal") {
    return Option.some({ _tag: "Decimal", value: one.value + other.value });
  }
  if (one._tag !== "Money" || other._tag !== "Money") return Option.none();
  const { amount, currency } = one.value;
  return currency.code === other.value.currency.code
    ? Option.some({ _tag: "Money", value: { amount: Amount.sum(amount, other.value.amount), currency } })
    : Option.none();
};

/** Sums with one more value. */
const withOne = (sums: ReadonlyArray<Cell>, cell: Cell): ReadonlyArray<Cell> => {
  if (cell._tag === "Nothing") return sums;
  return Array.some(sums, (sum) => Option.isSome(plus(sum, cell)))
    ? Array.map(sums, (sum) => Option.getOrElse(plus(sum, cell), () => sum))
    : [...sums, cell];
};

/** What a report of a plugin adds up to, one row after the other, as only the plugin knows where they come from. */
const sumsOf = Effect.fnUntraced(function* (name: PluginReportName, filter: SpanFilter) {
  const { columns, span, totals: summed } = yield* PluginReports.layoutOf(name);
  const { today } = yield* Office;
  const rows = yield* PluginReports.rowsOf(name, spanOf(filter, today, span ?? undefined));
  const places = Array.map(summed, (column) => Array.findFirstIndex(columns, (one) => one.name === column));
  const { count, sums } = yield* Stream.runFold(
    rows,
    () => ({ count: 0, sums: Array.map(places, (): ReadonlyArray<Cell> => []) }),
    (all, row) => ({
      count: all.count + 1,
      sums: Array.zipWith(all.sums, places, (some, place) =>
        Option.match(
          Option.flatMap(place, (index) => Array.get(row, index)),
          { onNone: () => some, onSome: (cell) => withOne(some, cell) },
        ),
      ),
    }),
  );
  if (!Array.isReadonlyArrayNonEmpty(summed)) {
    return [sumIn(null, [{ _tag: "Count", value: count }])];
  }
  return yield* Effect.forEach(
    Array.zip(summed, sums),
    Effect.fnUntraced(function* ([column, cells]: readonly [string, ReadonlyArray<Cell>]) {
      if (Array.isReadonlyArrayNonEmpty(cells)) return sumIn(column, cells);
      const kind = Option.map(
        Array.findFirst(columns, (one) => one.name === column),
        Struct.get("kind"),
      );
      return sumIn(column, [yield* noneOf(Option.getOrUndefined(kind))]);
    }),
  );
});

/** What there is under an ID, by its name. */
const calledIn = <Id>(
  all: ReadonlyArray<{ readonly id: Id; readonly name: string | Translated }> = [],
  wanted: Id | undefined,
) =>
  Option.map(
    Array.findFirst(all, ({ id }) => id === wanted),
    ({ name }) => Cell.make({ _tag: "Text", value: name }),
  );

/** What a report is narrowed by, as its reader calls it. */
const partsOf = Effect.fnUntraced(function* (name: AnyReport, filter: ReportFilter) {
  const { country, group, product, server } = scopeIn(filter);
  const there = yield* choices(name);
  const found: Readonly<Record<ScopeName, Option.Option<Cell>>> = {
    group: calledIn(there.group, group),
    country: Option.map(Option.fromUndefinedOr(country), (value) => Cell.make({ _tag: "Country", value })),
    product: calledIn(there.product, product),
    server: calledIn(there.server, server),
  };
  return yield* Effect.forEach(
    Array.filter(Struct.keys(found), (scope) => scopeIn(filter)[scope] !== undefined),
    (scope) =>
      Effect.map(
        Effect.fromOption(found[scope], () => new NotFound()),
        (cell) => ({ scope, cell }),
      ),
  );
});

/** All of a report at once, with its sums and what it is narrowed by. What has more rows than a page shows is too long for that. */
export const whole = Effect.fn("Reports.whole")(function* (name: AnyReport, filter: ReportFilter) {
  const { today } = yield* Office;
  const { isComplete, period, rows } = yield* view(name, filter);
  if (!isComplete) return yield* refuse("report_too_long");
  return {
    period,
    until: period?.until ?? today,
    rows,
    sums: yield* totalsOf(name, filter),
    parts: yield* partsOf(name, filter),
  };
});

const nothing = Effect.succeed({});

/**
 * What the columns of a report add up to that say the most, in every currency that it has. A report that nothing can
 * be added up of says how many rows it has.
 */
export const totalsOf = Effect.fn("Reports.totalsOf")(function* (name: AnyReport, filter: ReportFilter) {
  if (!isOwn(name)) return yield* sumsOf(name, filter);
  if (!Array.isReadonlyArrayNonEmpty(totals[name])) {
    const { cells } = yield* tallied(name, { by: "rows" }, filter);
    return [sumIn(null, cells)];
  }
  return yield* Effect.forEach(
    totals[name],
    Effect.fnUntraced(function* (column) {
      const { cells, isMoney } = yield* tallied(name, { by: "sum", of: [column] }, filter);
      return sumIn(column, isMoney && cells.length === 0 ? [yield* noneOf("Money")] : cells);
    }),
  );
});

/** What waits for the staff, and how much there is, as far as whoever asks may see it. */
export const overview = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const may = yield* permitted;
  const {
    cancelRequests,
    customers,
    domainFindings,
    domains,
    failures,
    invoices,
    orders,
    services,
    settingDrafts,
    settingPlans,
  } = tables;
  const [ofOrders, ofBilling, ofServices, ofCustomers, ofLogs, ofSettings] = yield* Effect.all(
    [
      may("orders") ? Effect.all({ pendingOrders: read.$count(orders, isToCheck) }) : nothing,
      may("billing")
        ? Effect.all({
            overdueInvoices: read.$count(invoices, and(eq(invoices.status, "unpaid"), lt(invoices.dueOn, today))),
          })
        : nothing,
      may("services")
        ? Effect.all({
            cancelRequests: read.$count(cancelRequests, eq(cancelRequests.done, false)),
            pendingServices: read.$count(services, eq(services.status, "pending")),
            domainFindings: read.$count(domainFindings, isNull(domainFindings.side)),
            activeServices: read.$count(services, eq(services.status, "active")),
            activeDomains: read.$count(domains, eq(domains.status, "active")),
          })
        : nothing,
      may("customers")
        ? Effect.all({ activeCustomers: read.$count(customers, eq(customers.status, "active")) })
        : nothing,
      may("logs") ? Effect.all({ failures: read.$count(failures), daily: DailyHistory.state }) : nothing,
      may("settings")
        ? Effect.all({
            settingDrafts: read.$count(
              settingDrafts,
              // What has its time waits for nobody.
              notExists(
                read
                  .select()
                  .from(settingPlans)
                  .where(and(eq(settingPlans.id, settingDrafts.planId), eq(settingPlans.isOrdered, false))),
              ),
            ),
          })
        : nothing,
    ],
    { concurrency: 3 },
  );
  return { ...ofOrders, ...ofBilling, ...ofServices, ...ofCustomers, ...ofLogs, ...ofSettings } satisfies Overview;
}).pipe(Effect.withSpan("Reports.overview"));

type Sums = Readonly<Record<keyof Earned, { readonly now: Amount.Amount; readonly before: Amount.Amount }>>;

const earned = ({ code, decimals }: Quoted, { month, today, year }: Sums): Earned => {
  const inCurrency = ({ before, now }: Sums[keyof Sums]) => {
    const currency = { code, decimals };
    return { now: { amount: now, currency }, before: { amount: before, currency } };
  };
  return { today: inCurrency(today), month: inCurrency(month), year: inCurrency(year) };
};

/** The money of today, of this month and of this year, each beside what it was by the same time before. */
export const income = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now, settings, today } = yield* Office;
  const { currencies, customers, transactions } = tables;
  const { amount, createdAt, paidOn } = transactions;
  const own = yield* Currencies.standard;
  const here = DateTime.setZone(now, settings.timeZone);
  /** On the last day before counts what was there by this time, as today is not over either. */
  const compared = (
    then: DateTime.Zoned,
    beginningOf: (day: CalendarDate.CalendarDate) => CalendarDate.CalendarDate,
  ) => {
    const day = CalendarDate.ofInstant(then);
    const isNow = between(paidOn, beginningOf(today), today);
    const wasBefore = and(
      between(paidOn, beginningOf(day), day),
      or(lt(paidOn, day), lte(createdAt, DateTime.toUtc(then))),
    );
    return (what: SQL) => {
      const sumOf = (isIn: SQL | undefined) => sql`coalesce(sum(${what}) filter (where ${isIn}), 0)`.mapWith(amount);
      return { now: sumOf(isNow), before: sumOf(wasBefore) };
    };
  };
  const yearBefore = DateTime.subtract(here, { years: 1 });
  const isMeant = and(
    eq(transactions.isPast, false),
    between(paidOn, CalendarDate.startOfYear(CalendarDate.ofInstant(yearBefore)), today),
  );
  const ofToday = compared(DateTime.subtract(here, { days: 1 }), (day) => day);
  const ofMonth = compared(DateTime.subtract(here, { months: 1 }), (day) => CalendarDate.addMonths(day, 0, 1));
  const ofYear = compared(yearBefore, CalendarDate.startOfYear);
  const worth = convertedThen(sql`${amount}`);
  const days = worths(
    sql`select ${paidOn} as day, ${customers.currency} as currency
      from ${transactions} join ${customers} on ${customers.id} = ${transactions.customerId} where ${isMeant}`,
    DateTime.zoneToString(settings.timeZone),
  );
  const found = yield* read
    .select({
      currency: { code: currencies.code, decimals: currencies.decimals, rate: currencies.rate },
      today: ofToday(sql`${amount}`),
      month: ofMonth(sql`${amount}`),
      year: ofYear(sql`${amount}`),
      ownToday: ofToday(worth),
      ownMonth: ofMonth(worth),
      ownYear: ofYear(worth),
    })
    .from(transactions)
    .innerJoin(customers, eq(customers.id, transactions.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .innerJoin(sql`(${days}) as worths`, sql`worths.day = ${paidOn} and worths.currency = ${customers.currency}`)
    .where(isMeant)
    .groupBy(currencies.code)
    .orderBy(currencies.code);
  const totalOf = (span: "ownMonth" | "ownToday" | "ownYear") => {
    const all = (time: "before" | "now") => Amount.sumAll(Array.map(found, ({ [span]: sum }) => sum[time]));
    return { now: all("now"), before: all("before") };
  };
  return {
    total: earned(own, { today: totalOf("ownToday"), month: totalOf("ownMonth"), year: totalOf("ownYear") }),
    isConverted: Array.some(found, ({ currency }) => currency.code !== own.code),
    currencies: Array.map(found, ({ currency, ...sums }) => earned(currency, sums)),
  } satisfies Income;
}).pipe(Effect.withSpan("Reports.income"));
