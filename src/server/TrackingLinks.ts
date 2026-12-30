/** Links with a name: who follows them, and what is ordered after that. */
import { and, desc, eq, getColumns, inArray, lt, type SQL, sql } from "drizzle-orm";
import { Array, Effect, Number, pipe, Predicate, Struct } from "effect";

import type { TrackingLinkId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import type { Slug } from "#domain/Text";
import type {
  FollowedLink,
  TrackingLinkFilter,
  TrackingLinkIncome,
  TrackingLinkInput,
  TrackingLinkUse,
  TrackingLinkView,
} from "#domain/TrackingLinks";

import { Actor, columns } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { matching, searchable } from "./database/Search.ts";
import * as Limits from "./Limits.ts";
import { asked, audit, first, inquiry, known, Office, operation } from "./Operation.ts";
import * as OrderIncome from "./OrderIncome.ts";
import * as Promotions from "./Promotions.ts";

const { orders, promotions, trackingLinkDays, trackingLinks } = tables;

const sumOf = (column: typeof trackingLinkDays.carts) =>
  Effect.map(
    Database,
    ({ read }) =>
      sql<number>`coalesce((${read
        .select({ sum: sql`sum(${column})::int` })
        .from(trackingLinkDays)
        .where(eq(trackingLinkDays.linkId, trackingLinks.id))}), 0)`,
  );

/** The links that are meant, the newest first, each with what came of it. */
const views = Effect.fnUntraced(function* (which: SQL | undefined, most: number) {
  const { read } = yield* Database;
  return yield* read
    .select({
      ...getColumns(trackingLinks),
      code: promotions.code,
      visitors: yield* sumOf(trackingLinkDays.visitors),
      carts: yield* sumOf(trackingLinkDays.carts),
      orders: read.$count(orders, and(OrderIncome.standing, eq(orders.trackingLinkId, trackingLinks.id))),
    })
    .from(trackingLinks)
    .leftJoin(promotions, eq(promotions.id, trackingLinks.promotionId))
    .where(which)
    .orderBy(desc(trackingLinks.id))
    .limit(most);
});

/** The part of a list that a filter asks for. */
const isChosen = ({ before, promotionId, search }: TrackingLinkFilter) =>
  and(
    before === undefined ? undefined : lt(trackingLinks.id, before),
    promotionId === undefined ? undefined : eq(trackingLinks.promotionId, promotionId),
    matching(search, searchable.trackingLink(trackingLinks)),
  );

/** The links that match, the newest first. */
export const list = Effect.fn("TrackingLinks.list")(function* (filter: TrackingLinkFilter) {
  return pageOf(yield* views(isChosen(filter), oneMore(filter)), filter);
});

/** What the links of a list have brought in. */
export const incomes = Effect.fn("TrackingLinks.incomes")(function* (filter: TrackingLinkFilter) {
  const { read } = yield* Database;
  const chosen = read
    .select({ id: trackingLinks.id })
    .from(trackingLinks)
    .where(isChosen(filter))
    .orderBy(desc(trackingLinks.id))
    .limit(oneMore(filter));
  const found = yield* OrderIncome.by(orders.trackingLinkId, inArray(orders.trackingLinkId, chosen));
  return Array.flatMap(found, ({ id, income, ordered }) =>
    Predicate.isNull(id) ? [] : [{ id, income, ordered }],
  ) satisfies ReadonlyArray<TrackingLinkIncome>;
});

export const view = Effect.fn("TrackingLinks.view")(function* (id: TrackingLinkId) {
  const [found] = yield* views(eq(trackingLinks.id, id), 1);
  return (yield* asked(Effect.succeed(found))) satisfies TrackingLinkView;
});

/** What came of a link, day by day or month by month. */
export const use = Effect.fn("TrackingLinks.use")(function* (id: TrackingLinkId) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { createdOn } = yield* asked(
    read.query.trackingLinks.findFirst({ where: { id }, columns: { createdOn: true } }),
  );
  const followed = yield* read
    .select(Struct.pick(trackingLinkDays, ["day", "visitors", "carts"]))
    .from(trackingLinkDays)
    .where(eq(trackingLinkDays.linkId, id));
  const { days, income, ordered, sold } = yield* OrderIncome.course(eq(orders.trackingLinkId, id));
  const { parts, step } = OrderIncome.spread(
    [
      ...Array.map(followed, (one) => ({ ...one, orders: 0 })),
      ...Array.map(days, (one) => ({ ...one, visitors: 0, carts: 0 })),
    ],
    { from: createdOn, until: today },
  );
  return {
    income,
    ordered,
    paid: pipe(days, Array.map(Struct.get("paid")), Number.sumAll),
    span: {
      step,
      parts: Array.map(parts, ({ found, from }) => {
        const total = (figure: "carts" | "orders" | "visitors") =>
          pipe(found, Array.map(Struct.get(figure)), Number.sumAll);
        return { from, visitors: total("visitors"), carts: total("carts"), orders: total("orders") };
      }),
    },
    sold: Array.map(sold, Struct.omit(["off"])),
  } satisfies TrackingLinkUse;
});

const saved = (id: TrackingLinkId, name: string) =>
  audit({ _tag: "RecordSaved", record: "trackingLink", name, recordId: id });

export const add = Effect.fn("TrackingLinks.add")(function* (input: TrackingLinkInput) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { id } = yield* known(
    first(
      writer
        .insert(trackingLinks)
        .values({ ...input, createdOn: today })
        .returning({ id: trackingLinks.id }),
    ),
  );
  yield* saved(id, input.name);
  return id;
});

export const edit = Effect.fn("TrackingLinks.edit")(function* (id: TrackingLinkId, input: TrackingLinkInput) {
  const writer = yield* Writer;
  yield* asked(
    first(writer.update(trackingLinks).set(input).where(eq(trackingLinks.id, id)).returning({ id: trackingLinks.id })),
  );
  yield* saved(id, input.name);
});

/** Deletes a link with what it has counted. The orders stay as they are. */
export const remove = Effect.fn("TrackingLinks.remove")(function* (id: TrackingLinkId) {
  const writer = yield* Writer;
  const { name } = yield* asked(
    first(writer.delete(trackingLinks).where(eq(trackingLinks.id, id)).returning({ name: trackingLinks.name })),
  );
  yield* audit({ _tag: "RecordDeleted", record: "trackingLink", name });
});

/** The link for which an order counts. One that is not there any more counts nothing. */
export const idOf = Effect.fn("TrackingLinks.idOf")(function* (slug: Slug | undefined) {
  if (slug === undefined) return undefined;
  const { read } = yield* Database;
  const found = yield* read.query.trackingLinks.findFirst({ where: { slug }, columns: { id: true } });
  return found?.id;
});

/** Counts a visitor of a link, for the first time on a day. */
const count = Effect.fnUntraced(function* (id: TrackingLinkId, figure: "carts" | "visitors") {
  const { ip } = columns(yield* Actor);
  if (!(yield* Limits.isFirst(["trackingLink", id, figure, Limits.visitorOf(ip)], "1 day"))) return;
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { today } = yield* Office;
      yield* writer
        .insert(trackingLinkDays)
        .values({ linkId: id, day: today, [figure]: 1 })
        .onConflictDoUpdate({
          target: [trackingLinkDays.linkId, trackingLinkDays.day],
          set: { [figure]: sql`${trackingLinkDays[figure]} + 1` },
        });
    }),
  );
});

/** Counts someone who follows a link, and says where it leads. */
export const follow = Effect.fn("TrackingLinks.follow")(function* (slug: Slug) {
  const { read } = yield* Database;
  const { id, promotionId, ...link } = yield* asked(
    Effect.orDie(
      read.query.trackingLinks.findFirst({
        where: { slug },
        columns: { id: true, promotionId: true, target: true, days: true },
      }),
    ),
  );
  yield* count(id, "visitors");
  return {
    ...link,
    promotion: Predicate.isNull(promotionId) ? null : yield* inquiry(Promotions.usableCode(promotionId)),
  } satisfies FollowedLink;
});

/** Counts someone who has followed a link and puts something into the cart. */
export const begin = Effect.fn("TrackingLinks.begin")(function* (slug: Slug) {
  const { read } = yield* Database;
  const { id } = yield* asked(
    Effect.orDie(read.query.trackingLinks.findFirst({ where: { slug }, columns: { id: true } })),
  );
  yield* count(id, "carts");
});
