/**
 * What products have cost in the store, and from when to when. It is written down as soon as a price holds, also where it
 * only follows the exchange rates, so that nobody has to say, or can, what something cost before it became cheaper.
 */
import { and, desc, eq, exists, gt, gte, inArray, isNull, lt, min, not, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, DateTime, Effect, Option, Struct } from "effect";

import type * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Cycle } from "#domain/Cycle";
import type { ProductId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import type { PriceSpan, PriceSpanFilter } from "#domain/Prices";
import type { CurrencyCode } from "#domain/Text";
import { SoldProductStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import { currencies, priceSpans, prices, products } from "./database/schema/index.ts";
import { known, Office } from "./Operation.ts";

const isForSale = inArray(products.status, [...SoldProductStatus.literals]);

/** What holds of the prices of a product, or of all, is written down: those that are over end, and new ones begin. */
export const note = Effect.fn("PriceSpans.note")(function* (id?: ProductId) {
  const writer = yield* Writer;
  const { now: since } = yield* Office;
  const isSame = and(
    eq(prices.productId, priceSpans.productId),
    eq(prices.currency, priceSpans.currency),
    eq(prices.cycle, priceSpans.cycle),
    eq(prices.price, priceSpans.price),
  );
  const holds = exists(
    writer
      .select({ id: prices.id })
      .from(prices)
      .innerJoin(products, eq(products.id, prices.productId))
      .where(and(isSame, isForSale)),
  );
  const isOver = and(isNull(priceSpans.until), id === undefined ? undefined : eq(priceSpans.productId, id), not(holds));
  // What did not last at all was seen by nobody.
  yield* writer.delete(priceSpans).where(and(isOver, gte(priceSpans.since, since)));
  yield* writer.update(priceSpans).set({ until: since }).where(isOver);
  const begun = yield* writer
    .select({ productId: products.id, ...Struct.pick(prices, ["currency", "cycle", "price"]) })
    .from(prices)
    .innerJoin(products, eq(products.id, prices.productId))
    .leftJoin(priceSpans, and(isSame, isNull(priceSpans.until)))
    .where(and(isForSale, isNull(priceSpans.id), id === undefined ? undefined : eq(products.id, id)));
  yield* Effect.forEach(Array.chunksOf(begun, 1000), (some) =>
    writer.insert(priceSpans).values(Array.map(some, (price) => ({ ...price, since }))),
  );
});

/** What a product cost at least in the days before it became cheaper, in a cycle. */
export type Before = (id: ProductId, cycle: Cycle) => Amount.Amount | null;

export const nothingBefore: Before = () => null;

/** So many days a price counts after something else holds, which is what the law of the European Union asks for. */
const counting = 30;

/**
 * What products cost before they became cheaper, as far as they are to be shown as such: the lowest price of the 30 days
 * before the one that holds began. A price that follows the exchange rates is another one every day, so there it is the one
 * in the default currency that says when it began.
 */
export const beforeOf = Effect.fn("PriceSpans.beforeOf")(function* (
  all: ReadonlyArray<Pick<typeof products.$inferSelect, "id" | "reducedUntil">>,
  currency: CurrencyCode,
) {
  const { settings, today } = yield* Office;
  const shown = Array.filter(
    all,
    ({ reducedUntil }) => reducedUntil !== null && !CalendarDate.isBefore(reducedUntil, today),
  );
  if (Array.isReadonlyArrayEmpty(shown)) return nothingBefore;
  const { read } = yield* Database;
  const [now, then] = [alias(priceSpans, "now"), alias(priceSpans, "then")];
  const own = read.select({ code: currencies.code }).from(currencies).where(eq(currencies.isDefault, true));
  const found = yield* read
    .select({ productId: prices.productId, cycle: prices.cycle, least: min(then.price) })
    .from(prices)
    .innerJoin(
      now,
      and(
        eq(now.productId, prices.productId),
        eq(now.cycle, prices.cycle),
        isNull(now.until),
        settings.pricesFollowRates
          ? sql`${now.currency} = case when ${prices.isFixed} then ${prices.currency} else (${own}) end`
          : eq(now.currency, prices.currency),
      ),
    )
    .innerJoin(
      then,
      and(
        eq(then.productId, prices.productId),
        eq(then.cycle, prices.cycle),
        eq(then.currency, prices.currency),
        lt(then.since, now.since),
        gt(then.until, sql`${now.since} - make_interval(days => ${counting})`),
      ),
    )
    .where(and(inArray(prices.productId, Array.map(shown, Struct.get("id"))), eq(prices.currency, currency)))
    .groupBy(prices.id)
    .having(gt(min(then.price), prices.price));
  return ((id, cycle) =>
    Option.getOrNull(
      Option.map(
        Array.findFirst(found, (one) => one.productId === id && one.cycle === cycle),
        Struct.get("least"),
      ),
    )) satisfies Before;
});

/** What a product would be said to have cost before, if it cost something else from now on. */
export const beforeNow = Effect.fn("PriceSpans.beforeNow")(function* (id: ProductId, currency: CurrencyCode) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const found = yield* read
    .select({ cycle: priceSpans.cycle, least: min(priceSpans.price) })
    .from(priceSpans)
    .where(
      and(
        eq(priceSpans.productId, id),
        eq(priceSpans.currency, currency),
        or(isNull(priceSpans.until), gt(priceSpans.until, DateTime.subtract(now, { days: counting }))),
      ),
    )
    .groupBy(priceSpans.cycle);
  return (cycle: Cycle) =>
    Option.getOrNull(
      Option.map(
        Array.findFirst(found, (one) => one.cycle === cycle),
        Struct.get("least"),
      ),
    );
});

/** What a product has cost in a currency, the newest first. */
export const list = Effect.fn("PriceSpans.list")(function* (
  productId: ProductId,
  { currency: code, ...part }: PriceSpanFilter,
) {
  const { read } = yield* Database;
  const currency = yield* known(
    read.query.currencies.findFirst({
      columns: { code: true, decimals: true },
      where: code === undefined ? { isDefault: true } : { code },
    }),
  );
  const found = yield* read
    .select(Struct.pick(priceSpans, ["id", "cycle", "price", "since", "until"]))
    .from(priceSpans)
    .where(
      and(
        eq(priceSpans.productId, productId),
        eq(priceSpans.currency, currency.code),
        part.before === undefined ? undefined : lt(priceSpans.id, part.before),
      ),
    )
    .orderBy(desc(priceSpans.id))
    .limit(oneMore(part));
  return pageOf(
    Array.map(found, ({ price: amount, ...span }): PriceSpan => ({ ...span, price: { amount, currency } })),
    part,
  );
});
