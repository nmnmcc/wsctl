/** Discounts for a code: what staff see and change of them. `Pricing.ts` says when one can be used. */
import { and, count, desc, eq, getColumns, inArray, lt, notExists, or, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { Array, Effect, Schema, Struct } from "effect";

import type { PromotionId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import {
  type PromotionBatch,
  PromotionCode,
  type PromotionCounts,
  type PromotionCountsFilter,
  type PromotionFilter,
  type PromotionInput,
  PromotionRefusal,
  PromotionStanding,
  type PromotionState,
  type PromotionStop,
  type PromotionView,
} from "#domain/Promotions";
import type { CartQuote } from "#domain/Store";

import { Actor, columns } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import {
  orders,
  products,
  promotionGroups,
  promotionNeeds,
  promotionProducts,
  promotions,
} from "./database/schema/index.ts";
import { matching, searchable } from "./database/Search.ts";
import * as Limits from "./Limits.ts";
import { asked, audit, first, known, Office } from "./Operation.ts";
import { standing } from "./OrderIncome.ts";
import * as Tokens from "./security/Tokens.ts";
import { Tallies } from "./Tallies.ts";

/** How many orders have used a promotion. */
const usesOf = Effect.map(Database, ({ read }) =>
  read.$count(orders, and(standing, eq(orders.promotionId, promotions.id))),
);

/** Whether something with days and a number of uses can be ordered today. What staff did counts before its days, and these before its uses. */
export const standingOf = Effect.fnUntraced(function* (
  {
    endsOn,
    isStopped,
    maxUses,
    startsOn,
  }: Readonly<Record<"endsOn" | "isStopped" | "maxUses" | "startsOn", AnyPgColumn>>,
  uses: SQL,
) {
  const { today } = yield* Office;
  return sql<PromotionStanding>`case
    when ${isStopped} then 'stopped'
    when ${endsOn} < ${today} then 'over'
    when ${uses} >= ${maxUses} then 'used_up'
    when ${startsOn} > ${today} then 'planned'
    else 'running'
  end`;
});

/** The same for a promotion. */
const standingNow = Effect.flatMap(usesOf, (uses) => standingOf(promotions, sql`${uses}`));

/** The code of a promotion as long as it can be used. */
export const usableCode = Effect.fn("Promotions.usableCode")(function* (id: PromotionId) {
  const { read } = yield* Database;
  const [found] = yield* read
    .select({ code: promotions.code })
    .from(promotions)
    .where(and(eq(promotions.id, id), eq(yield* standingNow, "running")));
  return found?.code ?? null;
});

/** The part of the list where a promotion is. */
const partOf: Readonly<Record<PromotionStanding, PromotionState>> = {
  running: "running",
  planned: "planned",
  over: "ended",
  used_up: "ended",
  stopped: "ended",
};
const standingsIn = (state: PromotionState) => Array.filter(PromotionStanding.literals, (one) => partOf[one] === state);

/** What a filter asks of promotions, whichever part of the list is shown. */
const meant = Effect.fnUntraced(function* ({ kind, product, search }: PromotionCountsFilter) {
  const { read } = yield* Database;
  const named = read
    .select({ id: promotionProducts.promotionId })
    .from(promotionProducts)
    .where(eq(promotionProducts.promotionId, promotions.id));
  return and(
    matching(search, searchable.promotion(promotions)),
    narrowed(kind, (one) => eq(sql`${promotions.discount} ->> '_tag'`, one)),
    narrowed(product, (one) =>
      and(
        sql`${promotions.subject} ->> '_tag' <> 'Domains'`,
        or(
          notExists(named),
          inArray(
            promotions.id,
            read
              .select({ id: promotionProducts.promotionId })
              .from(promotionProducts)
              .where(eq(promotionProducts.productId, one)),
          ),
        ),
      ),
    ),
  );
});

/** The same with the part of the list that is shown. */
const isChosen = Effect.fnUntraced(function* ({ state, ...filter }: Omit<PromotionFilter, "before">) {
  return and(state === undefined ? undefined : inArray(yield* standingNow, standingsIn(state)), yield* meant(filter));
});

/** So many of the newest that a filter asks for. */
export const newest = Effect.fn("Promotions.newest")(function* (filter: Omit<PromotionFilter, "before">, most: number) {
  const { read } = yield* Database;
  return yield* read
    .select(Struct.pick(promotions, ["id", "code"]))
    .from(promotions)
    .where(yield* isChosen(filter))
    .orderBy(desc(promotions.id))
    .limit(most);
});

/** The part of a list that a filter asks for, by the IDs of its promotions, and one more if there are more. */
export const chosen = Effect.fn("Promotions.chosen")(function* ({ before, ...filter }: PromotionFilter) {
  const { read } = yield* Database;
  return read
    .select({ id: promotions.id })
    .from(promotions)
    .where(and(before === undefined ? undefined : lt(promotions.id, before), yield* isChosen(filter)))
    .orderBy(desc(promotions.id))
    .limit(oneMore(filter));
});

/** The promotions that match, the newest first. */
export const list = Effect.fn("Promotions.list")(function* (filter: PromotionFilter) {
  const { read } = yield* Database;
  const found = yield* read
    .select({
      ...Struct.pick(getColumns(promotions), [
        "code",
        "discount",
        "endsOn",
        "id",
        "maxUses",
        "recurring",
        "renewals",
        "startsOn",
        "subject",
      ]),
      uses: yield* usesOf,
      standing: yield* standingNow,
    })
    .from(promotions)
    .where(inArray(promotions.id, yield* chosen(filter)))
    .orderBy(desc(promotions.id));
  const named = yield* read
    .select({ id: promotionProducts.promotionId, name: products.name })
    .from(promotionProducts)
    .innerJoin(products, eq(products.id, promotionProducts.productId))
    .where(inArray(promotionProducts.promotionId, Array.map(found, Struct.get("id"))))
    .orderBy(products.position, products.id);
  return pageOf(
    Array.map(found, (promotion) => ({
      ...promotion,
      products: Array.flatMap(named, ({ id, name }) => (id === promotion.id ? [name] : [])),
    })),
    filter,
  );
});

/** How many promotions match in each part of the list. */
export const counts = Effect.fn("Promotions.counts")(function* (filter: PromotionCountsFilter) {
  const { read } = yield* Database;
  const found = yield* (
    read
      .select({ standing: yield* standingNow, count: count() })
      .from(promotions)
      .where(yield* meant(filter))
      // The first of what is selected, as the database takes the same expression with other parameters for another one.
      .groupBy(sql`1`)
  );
  const inState = (state?: PromotionState) =>
    Array.reduce(found, 0, (sum, one) =>
      state === undefined || partOf[one.standing] === state ? sum + one.count : sum,
    );
  return {
    all: inState(),
    running: inState("running"),
    planned: inState("planned"),
    ended: inState("ended"),
  } satisfies PromotionCounts;
});

/** Ends a promotion before its last day, or lets it go on. What was ordered with it is renewed as was agreed. */
export const stop = Effect.fn("Promotions.stop")(function* (id: PromotionId, { isStopped }: PromotionStop) {
  const writer = yield* Writer;
  const { code } = yield* asked(
    first(
      writer.update(promotions).set({ isStopped }).where(eq(promotions.id, id)).returning({ code: promotions.code }),
    ),
  );
  yield* audit({ _tag: "RecordSaved", record: "promotion", name: code, recordId: id });
});

type Restrictions = Pick<PromotionInput, "groups" | "needs" | "products">;
type Ids = Array.NonEmptyReadonlyArray<PromotionId>;

/** Says for which products and groups of customers some promotions are, and which products they ask for. */
const restrict = Effect.fnUntraced(function* (ids: Ids, { groups, needs, products: named }: Restrictions) {
  const writer = yield* Writer;
  yield* writer.delete(promotionNeeds).where(inArray(promotionNeeds.promotionId, ids));
  yield* writer.delete(promotionProducts).where(inArray(promotionProducts.promotionId, ids));
  yield* writer.delete(promotionGroups).where(inArray(promotionGroups.promotionId, ids));
  // A statement takes only so many values.
  yield* Effect.forEach(Array.chunksOf(ids, 100), (some) =>
    Effect.gen(function* () {
      const ofProducts = Array.flatMap(some, (promotionId) =>
        Array.map(named, (productId) => ({ promotionId, productId })),
      );
      const asking = Array.flatMap(some, (promotionId) =>
        Array.map(needs, (productId) => ({ promotionId, productId })),
      );
      const ofGroups = Array.flatMap(some, (promotionId) => Array.map(groups, (groupId) => ({ promotionId, groupId })));
      if (ofProducts.length > 0) yield* writer.insert(promotionProducts).values(ofProducts);
      if (asking.length > 0) yield* writer.insert(promotionNeeds).values(asking);
      if (ofGroups.length > 0) yield* writer.insert(promotionGroups).values(ofGroups);
    }),
  );
});

/** Keeps a promotion under each of some codes. */
const insert = Effect.fnUntraced(function* (
  codes: Array.NonEmptyReadonlyArray<PromotionCode>,
  { groups, needs, products: named, ...input }: Omit<PromotionInput, "code">,
) {
  const writer = yield* Writer;
  const added = yield* writer
    .insert(promotions)
    .values(Array.map(codes, (code) => ({ ...input, code })))
    .returning({ id: promotions.id });
  const ids = Array.map(added, Struct.get("id"));
  if (Array.isReadonlyArrayNonEmpty(ids)) yield* restrict(ids, { groups, needs, products: named });
  return ids;
});

export const add = Effect.fn("Promotions.add")(function* ({ code, ...input }: PromotionInput) {
  const [added] = yield* insert([code], input);
  const id = yield* known(Effect.succeed(added));
  yield* audit({ _tag: "RecordSaved", record: "promotion", name: code, recordId: id });
  return id;
});

/** A code that nobody can guess, of signs that nobody takes for others. */
export const secretCode = Effect.map(Tokens.text(10, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"), (text) =>
  PromotionCode.make(text),
);

/** Adds many promotions that are alike, each with a code of its own for one order. */
export const addAll = Effect.fn("Promotions.addAll")(function* ({ count: wanted, prefix, promotion }: PromotionBatch) {
  const codes = yield* Effect.forEach(Array.range(1, wanted), () =>
    Effect.map(secretCode, (code) => PromotionCode.make(`${prefix}-${code}`)),
  );
  yield* insert(codes, { ...promotion, maxUses: 1 });
  yield* audit({ _tag: "PromotionCodesMade", prefix, count: wanted });
  return codes;
});

export const edit = Effect.fn("Promotions.edit")(function* (id: PromotionId, input: PromotionInput) {
  const writer = yield* Writer;
  yield* asked(
    first(
      writer
        .update(promotions)
        .set(Struct.omit(input, ["groups", "needs", "products"]))
        .where(eq(promotions.id, id))
        .returning({ id: promotions.id }),
    ),
  );
  yield* restrict([id], input);
  yield* audit({ _tag: "RecordSaved", record: "promotion", name: input.code, recordId: id });
});

/** A promotion with everything that staff edit of it. */
export const view = Effect.fn("Promotions.view")(function* (id: PromotionId) {
  const { read } = yield* Database;
  const {
    groups,
    isStopped: _,
    needs,
    products: named,
    ...promotion
  } = yield* asked(
    read.query.promotions.findFirst({
      where: { id },
      with: {
        groups: { columns: { id: true } },
        needs: { columns: { id: true } },
        products: { columns: { id: true } },
      },
    }),
  );
  const now = yield* known(
    first(
      read
        .select({ standing: yield* standingNow, uses: yield* usesOf })
        .from(promotions)
        .where(eq(promotions.id, id)),
    ),
  );
  return {
    ...promotion,
    ...now,
    groups: Array.map(groups, Struct.get("id")),
    needs: Array.map(needs, Struct.get("id")),
    products: Array.map(named, Struct.get("id")),
  } satisfies PromotionView;
});

/** Deletes a promotion that was never used. One that was is ended by its last day. */
export const remove = Effect.fn("Promotions.remove")(function* (id: PromotionId) {
  const writer = yield* Writer;
  const { code } = yield* asked(
    first(writer.delete(promotions).where(eq(promotions.id, id)).returning({ code: promotions.code })),
  );
  yield* audit({ _tag: "RecordDeleted", record: "promotion", name: code });
});

const codes: Limits.Limit = { limit: 60, window: "1 minute" };

/**
 * Nobody shall find the codes of promotions by trying. Whoever has one asks with it at each change of their order, and many
 * behind the same address may have it from the same mail, so only what is no code counts.
 */
export const limitCodes = Effect.fn("Promotions.limitCodes")(function* (code: PromotionCode | null) {
  if (code === null) return;
  const tries = ["promotion", Limits.visitorOf(columns(yield* Actor).ip)] as const;
  yield* Limits.allow(tries, codes);
  const { read } = yield* Database;
  const found = yield* read.query.promotions.findFirst({ where: { code }, columns: { id: true } });
  if (found !== undefined) yield* Limits.giveBack(tries, codes);
});

const isRefusal = Schema.is(PromotionRefusal);

/**
 * Counts that a code did not count for what somebody wants, so that staff see what keeps people from using it. A cart has
 * its price anew with every change, so each visitor counts once in a day.
 */
export const noteRefusal = Effect.fn("Promotions.noteRefusal")(function* (
  promotion: Pick<NonNullable<CartQuote["promotion"]>, "code" | "refusal"> | null,
) {
  const actor = yield* Actor;
  // Staff who try it out for a customer are none of them.
  if (promotion === null || promotion.refusal === null || (actor._tag !== "Guest" && actor._tag !== "User")) return;
  const { code, refusal } = promotion;
  const { rule } = refusal;
  if (!isRefusal(rule)) return;
  const { read } = yield* Database;
  const found = yield* read.query.promotions.findFirst({ where: { code }, columns: { id: true } });
  if (found === undefined) return;
  const isFirst = yield* Limits.isFirst(["refusal", found.id, rule, Limits.visitorOf(actor.ip)], "1 day");
  if (isFirst) yield* Tallies.use(({ refuse }) => refuse(found.id, rule));
});
