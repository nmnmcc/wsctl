/** The few figures that say the most about a report. They come from it, or from others about the same. */
import { type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { Array, Effect, Option, Stream, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { Cell, type ColumnName, type Headline, type HeadlineName, type ReportName } from "#domain/Reports";
import { before as timeBefore, type SpanFilter } from "#domain/Spans";

import { Office } from "./Operation.ts";
import { agingAsWhole, incomeAsWhole, queryOf, supportAsWhole } from "./ReportQueries.ts";
import { inOwn, questionOf, tableOf } from "./Reports.ts";

type Columns = Readonly<Partial<Record<ColumnName, SQLWrapper>>>;

/** Which rows of a report are meant, what they are worth, and how many things each is about. */
interface Meant {
  readonly money?: ColumnName;
  readonly which?: (columns: Columns) => SQL;
  readonly times?: ColumnName;
}

const none = sql`null::jsonb`;

/** What some rows of a report come to: how many things they are about, and their money in the currency of the operator. */
const summed = Effect.fnUntraced(function* (
  name: ReportName,
  filter: SpanFilter,
  { money, times, which = () => sql`true` }: Meant,
) {
  const { from, given, ...query } = queryOf(name, yield* questionOf(name, filter));
  const columns: Columns = query.columns;
  const value = money === undefined ? none : sql`${columns[money] ?? none}`;
  const each = times === undefined ? sql`1` : sql`${columns[times] ?? sql`1`}`;
  const rows = yield* Stream.runCollect(
    yield* tableOf(
      [
        ["money", "Money"],
        ["times", "Count"],
      ],
      {
        money: sql`case when value -> 'currency' is not null then jsonb_build_object(
          'currency', value -> 'currency', 'amount', sum((value ->> 'amount')::bigint)) end`,
        times: sql`sum(times)`,
      },
      sql`from (select ${value} as value, ${each} as times, (${which(columns)}) as is_meant ${from}) as counted
        where is_meant group by value -> 'currency'`,
      given,
    ),
  );
  const { convertedOf, own } = yield* inOwn;
  const cells = Array.flatten(rows);
  return {
    isThere: rows.length > 0,
    money: {
      amount: Amount.sumAll(Array.map(Array.filter(cells, Cell.guards.Money), (cell) => convertedOf(cell.value))),
      currency: own,
    },
    times: Array.reduce(cells, 0, (sum, cell) => (cell._tag === "Count" ? sum + cell.value : sum)),
  };
});

const asMoney = (value: Extract<Cell, { readonly _tag: "Money" }>["value"]): Cell => ({ _tag: "Money", value });
const asCount = (value: number): Cell => ({ _tag: "Count", value });

const amountOf = (columns: Columns, column: ColumnName) => sql`(${columns[column] ?? none} ->> 'amount')::bigint`;

const recurring = Effect.gen(function* () {
  const { today } = yield* Office;
  const month = { from: CalendarDate.startOfMonth(today), until: today };
  const lastDay = CalendarDate.addDays(month.from, -1);
  const nextEnd = CalendarDate.addDays(CalendarDate.addMonths(today, 2, 1), -1);
  const now = yield* summed("recurring", {}, { money: "monthly" });
  const before = yield* summed(
    "recurring_months",
    { from: CalendarDate.startOfMonth(lastDay), until: lastDay },
    { money: "monthly" },
  );
  const change = (which: SQL) =>
    summed("recurring_changes", month, {
      money: "difference",
      times: "items",
      which: (columns) => sql`${amountOf(columns, "difference")} ${which}`,
    });
  const begun = yield* change(sql`> 0`);
  const ended = yield* change(sql`< 0`);
  // What has no day waits for a payment or for staff, and can come any time.
  const planned = yield* summed(
    "recurring_planned",
    {},
    { money: "difference", which: ({ ending = none }) => sql`${ending} is null or ${ending} <= ${nextEnd}` },
  );
  return [
    { name: "recurring", value: asMoney(now.money), beside: before.isThere ? asMoney(before.money) : null },
    { name: "recurring_begun", value: asMoney(begun.money), beside: asCount(begun.times) },
    { name: "recurring_ended", value: asMoney(ended.money), beside: asCount(ended.times) },
    {
      name: "recurring_next",
      value: asMoney({ ...now.money, amount: Amount.sum(now.money.amount, planned.money.amount) }),
      beside: asMoney(planned.money),
    },
  ] satisfies ReadonlyArray<Headline>;
});

const leaving = Effect.fnUntraced(function* (filter: SpanFilter) {
  const { today } = yield* Office;
  const those = (name: HeadlineName, span: SpanFilter, isEnded: boolean) =>
    Effect.map(
      summed("leaving", span, {
        money: "monthly",
        which: ({ isEnded: hasEnded = sql`false` }) => (isEnded ? sql`${hasEnded}` : sql`not ${hasEnded}`),
      }),
      ({ money, times }): Headline => ({
        name,
        value: asCount(times),
        beside: asMoney({ ...money, amount: Amount.negate(money.amount) }),
      }),
    );
  const { times: expiring } = yield* summed("expiring", {}, {});
  return [
    yield* those("ended", filter, true),
    yield* those("requested", filter, false),
    { name: "expiring", value: asCount(expiring), beside: null },
    yield* those("ended_this_year", { from: CalendarDate.startOfYear(today), until: today }, true),
  ] satisfies ReadonlyArray<Headline>;
});

const support = Effect.fnUntraced(function* (filter: SpanFilter) {
  const { columns, from } = supportAsWhole(yield* questionOf("support", filter));
  const rows = yield* Stream.runCollect(
    yield* tableOf(
      [
        ["firstReplyHours", "Decimal"],
        ["tickets", "Count"],
        ["stillOpen", "Count"],
        ["rating", "Decimal"],
        ["opinions", "Count"],
      ],
      columns,
      from,
    ),
  );
  const cells = Option.getOrElse(Array.head(rows), () => []);
  const at = (index: number): Cell => Option.getOrElse(Array.get(cells, index), (): Cell => ({ _tag: "Nothing" }));
  return [
    { name: "first_reply", value: at(0), beside: null },
    { name: "tickets", value: at(1), beside: null },
    { name: "still_open", value: at(2), beside: null },
    { name: "rating", value: at(3), beside: at(4) },
  ] satisfies ReadonlyArray<Headline>;
});

/** What nobody has paid so far, how much of it is late, and who is late the longest. */
const aging = Effect.gen(function* () {
  const { columns, from } = agingAsWhole(yield* Office);
  const rows = yield* Stream.runCollect(
    yield* tableOf(
      [
        ["unpaid", "Money"],
        ["invoices", "Count"],
        ["overdue", "Money"],
        ["overdueInvoices", "Count"],
        ["overdueCustomers", "Count"],
        ["customers", "Count"],
        ["longest", "Count"],
        ["latest", "Text"],
      ],
      columns,
      from,
    ),
  );
  const cells = Option.getOrElse(Array.head(rows), () => []);
  const at = (index: number): Cell => Option.getOrElse(Array.get(cells, index), (): Cell => ({ _tag: "Nothing" }));
  const latest = at(7);
  return [
    { name: "unpaid", value: at(0), beside: at(1) },
    { name: "overdue", value: at(2), beside: at(3) },
    { name: "overdue_customers", value: at(4), beside: at(5) },
    { name: "longest_overdue", value: at(6), beside: latest._tag === "Nothing" ? null : latest },
  ] satisfies ReadonlyArray<Headline>;
});

const flows = ["received", "refunded", "fees", "net"] as const;
const spending = ["expenses", "afterExpenses"] as const;

/** What came in, went back and was spent, in the currency of the operator. If all was in that one, the sums of the report say it. */
const income = Effect.fnUntraced(function* (name: "gateways" | "income", filter: SpanFilter) {
  const shown = name === "income" ? [...flows, ...spending] : flows;
  const span = Struct.pick(yield* questionOf("income", filter), ["from", "until"]);
  const within = Effect.fnUntraced(function* (part: SpanFilter) {
    const { columns, from, given } = incomeAsWhole(yield* questionOf("income", part));
    const rows = yield* Stream.runCollect(
      yield* tableOf(
        [
          ...Array.map(shown, (each) => [each, "Money"] as const),
          [name === "income" ? "foreign" : "foreignPayments", "Count"],
        ],
        columns,
        from,
        given,
      ),
    );
    return Option.getOrElse(Array.head(rows), () => []);
  });
  const now = yield* within(span);
  const earlier = yield* within(timeBefore(span));
  if (!Array.some(now, (cell) => cell._tag === "Count" && cell.value > 0)) return [];
  return Array.flatMap(shown, (each, index): ReadonlyArray<Headline> => {
    const value = now[index];
    return value === undefined ? [] : [{ name: each, value, beside: earlier[index] ?? null }];
  });
});

/** The figures of a report, if it has any besides the sums of its columns. */
export const of = Effect.fn("Headlines.of")(function* (name: ReportName, filter: SpanFilter) {
  if (name === "recurring") return yield* recurring;
  if (name === "leaving") return yield* leaving(filter);
  if (name === "support") return yield* support(filter);
  if (name === "income" || name === "gateways") return yield* income(name, filter);
  if (name === "aging") return yield* aging;
  return [];
});
