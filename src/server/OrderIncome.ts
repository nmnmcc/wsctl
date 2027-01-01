/** What orders are worth: those that used a promotion, say, or that somebody placed after following a link. */
import { and, count, countDistinct, desc, eq, gt, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import { Array, Effect, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Cycle } from "#domain/Cycle";
import type { ProductId } from "#domain/Ids";
import type { Extension } from "#domain/Text";
import { OrderStatus } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { inOwn } from "./ProductSales.ts";
import { worth } from "./Worths.ts";

const { currencies, customers, domains, invoices, orders, products, services, upgrades } = tables;

/** The orders that stand: those that were not withdrawn. */
export const standing = inArray(orders.status, OrderStatus.pick(["pending", "active"]).literals);

/** What of an order counts as income: what is paid, or never had to be. */
const isPaid = or(isNull(orders.invoiceId), eq(invoices.status, "paid"));

/** The services and the domains that were ordered, and what was renewed or changed for less, as one table. */
const sold = Effect.map(Database, ({ read }) =>
  unionAll(
    read
      .select({
        orderId: services.orderId,
        productId: sql<ProductId | null>`(${services.ordered} ->> 'productId')::uuid`.as("product_id"),
        extension: sql<Extension | null>`null::text`.as("extension"),
        cycle: sql<Cycle | null>`${services.ordered} ->> 'cycle'`.as("cycle"),
        years: sql<number | null>`null::int`.as("years"),
        amount: services.firstAmount,
        off: services.firstDiscount,
      })
      .from(services),
    read
      .select({
        orderId: domains.orderId,
        productId: sql<ProductId | null>`null::uuid`.as("product_id"),
        extension: sql<Extension | null>`${domains.extension}`.as("extension"),
        cycle: sql<Cycle | null>`null::text`.as("cycle"),
        years: sql<number | null>`${domains.orderedYears}`.as("years"),
        amount: domains.firstAmount,
        off: domains.firstDiscount,
      })
      .from(domains),
    read
      .select({
        orderId: orders.id,
        productId: sql<ProductId | null>`${upgrades.productId}`.as("product_id"),
        extension: sql<Extension | null>`null::text`.as("extension"),
        cycle: sql<Cycle | null>`${upgrades.cycle}::text`.as("cycle"),
        years: sql<number | null>`null::int`.as("years"),
        amount: orders.loweredAmount,
        off: orders.loweredBy,
      })
      .from(orders)
      .leftJoin(upgrades, eq(upgrades.id, orders.upgradeId))
      .where(gt(orders.loweredBy, Amount.zero)),
  ).as("sold"),
);

/** What is added up of what was ordered, in whole units of the default currency. */
const figuresOf = (lines: Effect.Success<typeof sold>) => ({
  /** What it costs at first, whether or not it is paid. */
  ordered: sql`coalesce(sum(${worth(sql`${lines.amount}`)}), 0)`.mapWith(Number),
  /** What of that is paid. */
  income: sql`coalesce(sum(${worth(sql`${lines.amount}`)}) filter (where ${isPaid}), 0)`.mapWith(Number),
  /** What promotions and bundles took off. */
  off: sql`coalesce(sum(${worth(sql`${lines.off}`)}), 0)`.mapWith(Number),
});

/** What some orders are worth, for each of the promotions or links that they name. */
export const by = Effect.fn("OrderIncome.by")(function* <
  Column extends typeof orders.promotionId | typeof orders.trackingLinkId,
>(column: Column, which: SQL) {
  const { read } = yield* Database;
  const money = yield* inOwn;
  const lines = yield* sold;
  const found = yield* read
    .select({ id: column, ...figuresOf(lines) })
    .from(orders)
    .innerJoin(lines, eq(lines.orderId, orders.id))
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .leftJoin(invoices, eq(invoices.id, orders.invoiceId))
    .where(and(standing, which))
    .groupBy(column);
  return Array.map(found, ({ id, income, off, ordered }) => ({
    id,
    ordered: money(ordered),
    income: money(income),
    off: money(off),
  }));
});

/** What some orders have brought in. */
export const of = Effect.fn("OrderIncome.of")(function* (which: SQL | undefined) {
  const { read } = yield* Database;
  const money = yield* inOwn;
  const lines = yield* sold;
  const [found] = yield* read
    .select({ income: figuresOf(lines).income })
    .from(orders)
    .innerJoin(lines, eq(lines.orderId, orders.id))
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .leftJoin(invoices, eq(invoices.id, orders.invoiceId))
    .where(and(standing, which));
  return money(found?.income ?? 0);
});

/** What came of some orders: when they were placed, what was ordered, and what that brought in. */
export const course = Effect.fn("OrderIncome.course")(function* (which: SQL) {
  const { read } = yield* Database;
  const money = yield* inOwn;
  const lines = yield* sold;
  const isMeant = and(standing, which);
  const days = yield* read
    .select({ day: orders.placedOn, orders: count(), paid: sql`count(*) filter (where ${isPaid})`.mapWith(Number) })
    .from(orders)
    .leftJoin(invoices, eq(invoices.id, orders.invoiceId))
    .where(isMeant)
    .groupBy(orders.placedOn)
    .orderBy(orders.placedOn);
  const found = yield* read
    .select({
      product: products.name,
      extension: lines.extension,
      cycle: lines.cycle,
      years: lines.years,
      orders: countDistinct(orders.id),
      ...figuresOf(lines),
    })
    .from(orders)
    .innerJoin(lines, eq(lines.orderId, orders.id))
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .leftJoin(invoices, eq(invoices.id, orders.invoiceId))
    .leftJoin(products, eq(products.id, lines.productId))
    .where(isMeant)
    .groupBy(products.id, lines.extension, lines.cycle, lines.years)
    .orderBy(desc(countDistinct(orders.id)), products.position, products.id, lines.extension, lines.cycle, lines.years);
  const total = (figure: "income" | "off" | "ordered") =>
    money(Array.reduce(found, 0, (sum, one) => sum + one[figure]));
  return {
    days,
    ordered: total("ordered"),
    income: total("income"),
    off: total("off"),
    sold: Array.map(found, (one) => ({
      ...one,
      ordered: money(one.ordered),
      income: money(one.income),
      off: money(one.off),
    })),
  };
});

/** So many days are shown one by one. More of them are added up by months. */
const mostDays = 62;
/** So many months are shown, the latest ones. */
const mostMonths = 24;

/** Some time in days, or in months if there are many days, without gaps, each part with what falls into it. */
export const spread = <A extends { readonly day: CalendarDate.CalendarDate }>(
  found: ReadonlyArray<A>,
  { from, until }: { readonly from: CalendarDate.CalendarDate; readonly until: CalendarDate.CalendarDate },
) => {
  const days = CalendarDate.daysUntil(from, until) + 1;
  const step: "day" | "month" = days <= mostDays ? "day" : "month";
  const last = CalendarDate.addMonths(until, 0, 1);
  const starts =
    step === "day"
      ? Array.makeBy(days, (index) => CalendarDate.addDays(from, index))
      : Array.filter(
          Array.makeBy(mostMonths, (index) => CalendarDate.addMonths(last, index + 1 - mostMonths, 1)),
          (month) => !CalendarDate.isBefore(month, CalendarDate.addMonths(from, 0, 1)),
        );
  return {
    step,
    parts: Array.map(starts, (start, index) => {
      const next = starts[index + 1];
      return {
        from: start,
        found: Array.filter(
          found,
          ({ day }) => !CalendarDate.isBefore(day, start) && (next === undefined || CalendarDate.isBefore(day, next)),
        ),
      };
    }),
  };
};

/** What came of what is offered for some days: when it was ordered, for what, and what that brought in. */
export const during = Effect.fn("OrderIncome.during")(function* (
  which: SQL,
  { endsOn, startsOn }: Readonly<Record<"endsOn" | "startsOn", CalendarDate.CalendarDate | null>>,
  today: CalendarDate.CalendarDate,
) {
  const { days, income, off, sold: items } = yield* course(which);
  // Its days say when it was ordered, and where it has none, the orders do.
  const earliest = days[0]?.day ?? today;
  const from = CalendarDate.min(startsOn ?? earliest, earliest);
  const until = endsOn === null ? today : CalendarDate.min(endsOn, today);
  const { parts, step } = CalendarDate.isBefore(until, from)
    ? { step: "day" as const, parts: [] }
    : spread(days, { from, until });
  return {
    income,
    off,
    span: {
      step,
      parts: Array.map(parts, ({ found, from: start }) => ({
        from: start,
        orders: Array.reduce(found, 0, (sum, one) => sum + one.orders),
      })),
    },
    sold: Array.map(items, Struct.omit(["ordered"])),
  };
});
