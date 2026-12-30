/** What promotions bring in: how much orders with a code are worth, what was taken off, and what was ordered when. */
import { and, desc, eq, inArray } from "drizzle-orm";
import { Array, Effect, Number, pipe, Predicate, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { PromotionId } from "#domain/Ids";
import type { PromotionFilter, PromotionIncome, PromotionUse } from "#domain/Promotions";
import { LiveServiceStatus } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { asked, Office } from "./Operation.ts";
import * as OrderIncome from "./OrderIncome.ts";
import * as Promotions from "./Promotions.ts";

const { orders, promotionRefusals, services } = tables;

/** What each promotion of a list has brought in and taken off. */
export const incomes = Effect.fn("PromotionSales.incomes")(function* (filter: PromotionFilter) {
  const found = yield* OrderIncome.by(
    orders.promotionId,
    inArray(orders.promotionId, yield* Promotions.chosen(filter)),
  );
  return Array.flatMap(found, ({ id, income, off }) =>
    Predicate.isNull(id) ? [] : [{ id, income, off }],
  ) satisfies ReadonlyArray<PromotionIncome>;
});

/** What came of a promotion. */
export const use = Effect.fn("PromotionSales.use")(function* (id: PromotionId) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { endsOn, startsOn } = yield* asked(
    read.query.promotions.findFirst({ where: { id }, columns: { endsOn: true, startsOn: true } }),
  );
  const { days, income, off, sold } = yield* OrderIncome.course(eq(orders.promotionId, id));
  // Its days say when it was used, and where it has none, the orders do.
  const first = days[0]?.day ?? today;
  const from = CalendarDate.min(startsOn ?? first, first);
  const until = endsOn === null ? today : CalendarDate.min(endsOn, today);
  const { parts, step } = CalendarDate.isBefore(until, from)
    ? { step: "day" as const, parts: [] }
    : OrderIncome.spread(days, { from, until });
  return {
    income,
    off,
    renewing: yield* read.$count(
      services,
      and(eq(services.promotionId, id), inArray(services.status, LiveServiceStatus.literals)),
    ),
    span: {
      step,
      parts: Array.map(parts, ({ found, from: start }) => ({
        from: start,
        orders: pipe(found, Array.map(Struct.get("orders")), Number.sumAll),
      })),
    },
    sold: Array.map(sold, Struct.omit(["ordered"])),
    refusals: yield* read
      .select({ rule: promotionRefusals.rule, times: promotionRefusals.times })
      .from(promotionRefusals)
      .where(eq(promotionRefusals.promotionId, id))
      .orderBy(desc(promotionRefusals.times), promotionRefusals.rule),
  } satisfies PromotionUse;
});
