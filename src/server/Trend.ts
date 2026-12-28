/** A picture of the business, by days, months or years. */
import { and, eq, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Number, pipe, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { type Step, stepsShown, type Trend } from "#domain/Trend";

import * as Currencies from "./Currencies.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { within } from "./database/Search.ts";
import { Office } from "./Operation.ts";
import { converted, worths } from "./Worths.ts";

const { customers, orders, transactions } = tables;

/** The first days of the steps that are shown. The last one has begun and is not over. */
const beginnings = (step: Step, today: CalendarDate.CalendarDate): Array.NonEmptyArray<CalendarDate.CalendarDate> =>
  Array.makeBy(stepsShown[step], (index) => {
    const ago = index + 1 - stepsShown[step];
    return step === "day"
      ? CalendarDate.addDays(today, ago)
      : step === "month"
        ? CalendarDate.addMonths(today, ago, 1)
        : CalendarDate.startOfYear(CalendarDate.addYears(today, ago));
  });

export const of = Effect.fn("Trend.of")(function* (step: Step) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const own = yield* Currencies.standard;
  const steps = beginnings(step, today);
  const zone = DateTime.zoneToString(settings.timeZone);
  const period = { from: Array.headNonEmpty(steps), until: today, zone };
  const beginning = (moment: typeof orders.createdAt | typeof transactions.createdAt) =>
    sql<CalendarDate.CalendarDate>`date_trunc(${sql.raw(`'${step}'`)}, ${moment} at time zone ${zone})::date::text`;
  const isMeant = and(eq(transactions.isPast, false), within(transactions.createdAt, period));
  const day = sql`(${transactions.createdAt} at time zone ${zone})::date`;
  const days = worths(
    sql`select ${day} as day, ${customers.currency} as currency
      from ${transactions} join ${customers} on ${customers.id} = ${transactions.customerId} where ${isMeant}`,
    zone,
  );
  const { ordered, paid } = yield* Effect.all(
    {
      ordered: read
        .select({ from: beginning(orders.createdAt).as("from"), count: sql`count(*)`.mapWith(globalThis.Number) })
        .from(orders)
        .where(within(orders.createdAt, period))
        .groupBy(sql`1`),
      paid: read
        .select({
          from: beginning(transactions.createdAt).as("from"),
          amount: sql`sum(${converted(sql`${transactions.amount}`)})`.mapWith(transactions.amount),
          isForeign: sql`bool_or(${customers.currency} <> ${own.code})`.mapWith(globalThis.Boolean),
        })
        .from(transactions)
        .innerJoin(customers, eq(customers.id, transactions.customerId))
        .innerJoin(sql`(${days}) as worths`, sql`worths.day = ${day} and worths.currency = ${customers.currency}`)
        .where(isMeant)
        .groupBy(sql`1`),
    },
    { concurrency: 2 },
  );
  return {
    step,
    points: Array.map(steps, (from) => ({
      from,
      orders: pipe(
        ordered,
        Array.filter((one) => one.from === from),
        Array.map(Struct.get("count")),
        Number.sumAll,
      ),
      income: {
        amount: pipe(
          paid,
          Array.filter((one) => one.from === from),
          Array.map(Struct.get("amount")),
          Amount.sumAll,
        ),
        currency: Struct.pick(own, ["code", "decimals"]),
      },
    })),
    isConverted: Array.some(paid, Struct.get("isForeign")),
  } satisfies Trend;
});
