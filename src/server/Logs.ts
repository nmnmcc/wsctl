/** What staff look up about the past: who did what, and what other systems were asked. */
import {
  and,
  type AnyColumn,
  count,
  countDistinct,
  desc,
  eq,
  inArray,
  or,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { Array, DateTime, Effect, Predicate, Struct } from "effect";

import { type Doings, doingsIn } from "#domain/Hooks";
import { ActivityId, type CustomerId, MistakeId, ModuleLogId, type OccasionId } from "#domain/Ids";
import type { ActivityEntry, CallAttempt, ModuleLogEntry, TimelineFilter } from "#domain/Logs";
import { lineOf } from "#domain/Markdown";
import type { LogFilter, RecordId } from "#domain/Matter";
import type { MistakeEntry } from "#domain/Mistakes";
import { oneMore, pageOf, size } from "#domain/Page";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { given, isFrom, joined, matching, searchable, since, within } from "./database/Search.ts";
import { asked, first, known, Office } from "./Operation.ts";
import { ofMistake, ofName } from "./Reference.ts";

const { customers, invoiceItems, orders, servers } = tables;

/** What each log says of an entry, whatever it is a log of. */
interface Kept {
  readonly createdAt: SQLWrapper;
  readonly occasion: SQLWrapper;
  /** The IDs of the records that the entry is about. */
  readonly names: SQLWrapper;
  /** Whose account it is about, where the log knows it. */
  readonly customerId?: SQLWrapper;
  /** Who signs in, if it is about that. */
  readonly userId?: SQLWrapper;
}

/** A mistake knows who met it, and says of nothing else that it is about it, as that could be anything. */
const nobody = sql`'[]'::jsonb`;

/** Whether an entry names a record, or an invoice for it: what is done about that is done about what it is for. */
const namingAny = (names: SQLWrapper, about: RecordId) =>
  sql`${names} ?| array(select ${about}::text union all
    select ${orders.invoiceId}::text from ${orders} where ${orders.id} = ${about} union all
    select ${invoiceItems.invoiceId}::text from ${invoiceItems}
    where ${or(sql`${invoiceItems.serviceId} = ${about}`, sql`${invoiceItems.domainId} = ${about}`)})`;

/** Whether an entry is meant, as far as every log is asked alike. All that one may look for in it is its text. */
export const inLog = Effect.fnUntraced(function* (filter: LogFilter) {
  const { settings } = yield* Office;
  const { read } = yield* Database;
  const zone = DateTime.zoneToString(settings.timeZone);
  const { about, from, occasion, search, until } = filter;
  const customer = matching(search, searchable.customer(customers));
  const named = read.select({ id: customers.id }).from(customers).where(customer);
  const isAbout = (whose: SQLWrapper | undefined) => (whose === undefined ? undefined : sql`${whose} = ${about}`);
  return ({ createdAt, customerId, names, occasion: its, userId }: Kept, text: SQL) =>
    and(
      about === undefined ? undefined : or(namingAny(names, about), isAbout(customerId), isAbout(userId)),
      occasion === undefined ? undefined : sql`${its} = ${occasion}`,
      from === undefined && until === undefined ? undefined : within(createdAt, { ...filter, zone }),
      customer === undefined
        ? undefined
        : or(matching(search, text), customerId === undefined ? undefined : inArray(customerId, named)),
    );
});

/** Finds the one who did something, whichever of these it was. */
export const whoActed = {
  admin: { columns: { name: true } },
  user: { columns: { name: true } },
} as const;

type Named = { readonly name: string } | null;

/** The name of the administrator or the person who acted. */
export const nameOf = ({ admin, user }: { readonly admin: Named; readonly user: Named }): string | null =>
  (admin ?? user)?.name ?? null;

/** What an entry of the log is about. */
export const entry = {
  columns: { id: true, actor: true, activity: true, program: true, ip: true, createdAt: true },
  with: { ...whoActed, person: { columns: { id: true, name: true } }, customer: ofName },
  orderBy: { id: "desc" },
} as const;

type Found = Omit<ActivityEntry, "name"> & Record<"admin" | "user", Named>;

export const entryOf = ({ admin, user, ...shown }: Found): ActivityEntry => ({
  ...shown,
  name: nameOf({ admin, user }),
});

/**
 * The same entries, those about tickets with whoever asked there. The log itself has them without a customer, as most of
 * what staff do in a ticket is not for the account.
 */
const ofTickets = Effect.fnUntraced(function* (entries: ReadonlyArray<ActivityEntry>) {
  const { read } = yield* Database;
  const ids = Array.flatMap(entries, ({ activity, customer }) =>
    customer === null && "ticketId" in activity ? [activity.ticketId] : [],
  );
  if (!Array.isReadonlyArrayNonEmpty(ids)) return entries;
  const found = yield* read.query.tickets.findMany({
    where: { id: { in: ids } },
    columns: { id: true },
    with: { customer: ofName },
  });
  const askers = new Map(Array.map(found, ({ customer, id }) => [id, customer] as const));
  return Array.map(entries, (shown) =>
    shown.customer === null && "ticketId" in shown.activity
      ? { ...shown, customer: askers.get(shown.activity.ticketId) ?? null }
      : shown,
  );
});

/** What can be asked of what was done. */
type ActivityFilter = LogFilter &
  Pick<TimelineFilter, "actor" | "adminId" | "area" | "before" | "limit" | "event" | "network" | "program">;

/** Whether something that was done is among these. */
export const isAmong =
  ({ events, records }: Doings) =>
  (activity: AnyColumn): SQL | undefined =>
    or(
      and(inArray(sql`${activity} ->> '_tag'`, [...events]), sql`${activity} ->> 'record' is null`),
      inArray(sql`${activity} ->> 'record'`, [...records]),
    );

/** What the reader is told of the log, if that is not all of it. */
type Told = (activity: AnyColumn) => SQL | undefined;

type Activities = typeof tables.activities;

/** Whether something that was done is among what is asked for. */
const isAsked = Effect.fnUntraced(function* (filter: Omit<ActivityFilter, "before">, told?: Told) {
  const { actor, adminId, area, event, network, program } = filter;
  const isMeant = yield* inLog(filter);
  return (
    logged: Pick<
      Activities,
      "activity" | "actor" | "actorId" | "createdAt" | "customerId" | "ip" | "names" | "occasion" | "program" | "userId"
    >,
  ) =>
    and(
      isMeant(logged, searchable.activity(logged)),
      program === undefined ? undefined : eq(logged.program, program),
      actor === undefined ? undefined : eq(logged.actor, actor),
      adminId === undefined ? undefined : eq(logged.actorId, adminId),
      area === undefined ? undefined : isAmong(doingsIn(area))(logged.activity),
      told?.(logged.activity),
      event === undefined ? undefined : sql`${logged.activity} ->> '_tag' = ${event}`,
      network === undefined ? undefined : isFrom(sql`nullif(${logged.ip}, '')::inet`, network),
    );
});

/** How often each kind of thing was done, the most frequent first. */
export const events = Effect.fn("Logs.events")(function* (
  filter: Omit<ActivityFilter, "before" | "event">,
  told?: Told,
) {
  const { read } = yield* Database;
  const { activities: logged } = tables;
  const event = sql<ActivityEntry["activity"]["_tag"]>`${logged.activity} ->> '_tag'`;
  return yield* read
    .select({ event, count: count() })
    .from(logged)
    .where((yield* isAsked(filter, told))(logged))
    .groupBy(event)
    .orderBy(desc(count()), event);
});

/** What was done, the latest first: anything, or only what is of some kinds. */
export const activities = Effect.fn("Logs.activities")(function* ({ before, ...filter }: ActivityFilter, told?: Told) {
  const { read } = yield* Database;
  const isMeant = yield* isAsked(filter, told);
  const found = yield* read.query.activities.findMany({
    ...entry,
    where: {
      id: since(ActivityId, before),
      RAW: (logged) => given(isMeant(logged)),
    },
    limit: oneMore(filter),
  });
  return pageOf(yield* ofTickets(Array.map(found, entryOf)), filter);
});

/** One thing that was done. It is not there for a reader who is not told of it. */
export const activityOf = Effect.fn("Logs.activityOf")(function* (id: RecordId, told?: Told) {
  const { read } = yield* Database;
  const { occasion, ...found } = yield* asked(
    read.query.activities.findFirst({
      ...entry,
      columns: { ...entry.columns, occasion: true },
      where: { id: ActivityId.make(id), RAW: ({ activity }) => given(told?.(activity)) },
    }),
  );
  const said = entryOf(found);
  const [shown = said] = yield* ofTickets([said]);
  return { occasion, entry: shown };
});

/** Some entries by their IDs, the latest first. */
export const some = Effect.fn("Logs.some")(function* (ids: ReadonlyArray<ActivityId>) {
  const { read } = yield* Database;
  return Array.map(yield* read.query.activities.findMany({ ...entry, where: { id: { in: [...ids] } } }), entryOf);
});

/** When a customer has asked for news and offers and when they ended them, the latest first. */
export const consents = Effect.fn("Logs.consents")(function* (customerId: CustomerId) {
  const { read } = yield* Database;
  const found = yield* read.query.activities.findMany({
    ...entry,
    where: {
      customerId,
      RAW: ({ activity }) => sql`${activity} ->> '_tag' in ('ConsentGiven', 'ConsentWithdrawn')`,
    },
  });
  return Array.map(found, entryOf);
});

/** What is told of a call, with which server it was, if it was one. */
export const ofCall = {
  columns: { id: true, matters: true, module: true, action: true, failed: true, took: true, createdAt: true },
  extras: {
    server: ({ names }: typeof tables.moduleLogs) => sql<ModuleLogEntry["server"]>`(
      select jsonb_build_object('id', ${servers.id}, 'name', ${servers.name}) from ${servers}
      where jsonb_exists(${names}, ${servers.id}::text) limit 1
    )`,
  },
  with: { customer: ofName },
} as const;

/** Who did the first thing that the log knows of each occasion. What wsctl has begun by itself is of nobody. */
export const startersOf = Effect.fnUntraced(function* (occasions: ReadonlyArray<OccasionId | null>) {
  const wanted = Array.dedupe(Array.filter(occasions, Predicate.isNotNull));
  if (Array.isReadonlyArrayEmpty(wanted)) return () => null;
  const { read } = yield* Database;
  const found = yield* read.query.activities.findMany({
    columns: { occasion: true, actor: true, program: true },
    with: whoActed,
    where: {
      occasion: { in: wanted },
      RAW: ({ id, occasion }) =>
        sql`not exists (select from ${tables.activities} before where before.occasion = ${occasion} and before.id < ${id})`,
    },
  });
  const starters = new Map(
    Array.flatMap(found, (one) =>
      one.actor === "system"
        ? []
        : [[one.occasion, { actor: one.actor, program: one.program, name: nameOf(one) }] as const],
    ),
  );
  return (occasion: OccasionId | null): ModuleLogEntry["by"] => starters.get(occasion) ?? null;
});

/** What panels, registrars and processors were asked, the latest first. */
export const calls = Effect.fn("Logs.calls")(function* (
  filter: LogFilter & Pick<TimelineFilter, "before" | "limit" | "module" | "only">,
) {
  const { read } = yield* Database;
  const { before, module, only } = filter;
  const isMeant = yield* inLog(filter);
  const found = yield* read.query.moduleLogs.findMany({
    ...ofCall,
    columns: { ...ofCall.columns, occasion: true },
    where: {
      id: since(ModuleLogId, before),
      module: given(module),
      failed: given(only === undefined ? undefined : true),
      RAW: (kept) => given(isMeant(kept, joined(kept.action, kept.request, kept.response))),
    },
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
  const { entries, next } = pageOf(found, filter);
  const starterOf = yield* startersOf(Array.map(entries, Struct.get("occasion")));
  return { entries: Array.map(entries, ({ occasion, ...call }) => ({ ...call, by: starterOf(occasion) })), next };
});

/** So many times before and after a call are told that the same was asked, and so much of what was said against it. */
const attemptsAround = 5;
const longestProblem = 200;

/** One time that another system was asked, with what was said, and how the same went before and after it. */
export const callOf = Effect.fn("Logs.callOf")(function* (entryId: RecordId) {
  const { read } = yield* Database;
  const id = ModuleLogId.make(entryId);
  const { names, occasion, ...found } = yield* asked(
    read.query.moduleLogs.findFirst({
      ...ofCall,
      columns: { ...ofCall.columns, names: true, request: true, response: true, occasion: true },
      where: { id },
    }),
  );
  const around = (side: "gt" | "lte", order: "asc" | "desc") =>
    read.query.moduleLogs.findMany({
      columns: { id: true, failed: true, took: true, createdAt: true, response: true, occasion: true },
      where: {
        module: found.module,
        action: found.action,
        id: { [side]: id },
        RAW: (kept) => eq(kept.names, names),
      },
      orderBy: { id: order },
      limit: side === "gt" ? attemptsAround : attemptsAround + 1,
    });
  const times = [...Array.reverse(yield* around("gt", "asc")), ...(yield* around("lte", "desc"))];
  const starterOf = yield* startersOf([occasion, ...Array.map(times, Struct.get("occasion"))]);
  const attempts = Array.map(times, ({ occasion: its, response, ...attempt }): CallAttempt => ({
    ...attempt,
    by: starterOf(its),
    problem: attempt.failed ? lineOf(response, longestProblem) : null,
  }));
  return { occasion, entry: { ...found, by: starterOf(occasion), attempts } };
});

/** At what wsctl itself has failed, the latest first. */
export const mistakes = Effect.fn("Logs.mistakes")(function* (
  filter: LogFilter & Pick<TimelineFilter, "before" | "limit">,
) {
  const { read } = yield* Database;
  const isMeant = yield* inLog(filter);
  const found: ReadonlyArray<MistakeEntry> = yield* read.query.mistakes.findMany({
    ...ofMistake,
    where: {
      id: since(MistakeId, filter.before),
      RAW: (kept) =>
        given(
          isMeant(
            { ...Struct.pick(kept, ["createdAt", "customerId", "occasion"]), names: nobody },
            searchable.mistake(kept),
          ),
        ),
    },
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
  return pageOf(found, filter);
});

/** One time that wsctl has failed, and how often it did at the same address. */
export const mistakeOf = Effect.fn("Logs.mistakeOf")(function* (id: RecordId) {
  const { read } = yield* Database;
  const { occasion, ...found } = yield* asked(
    read.query.mistakes.findFirst({
      columns: { ...ofMistake.columns, version: true, occasion: true },
      with: ofMistake.with,
      where: { id: MistakeId.make(id) },
    }),
  );
  const { method, path } = found;
  const latest: ReadonlyArray<MistakeEntry> = yield* read.query.mistakes.findMany({
    ...ofMistake,
    where: { method, path },
    orderBy: { id: "desc" },
    limit: size,
  });
  const alike = yield* known(
    first(
      read
        .select({
          times: count(),
          customers: countDistinct(tables.mistakes.customerId),
          firstAt: sql<DateTime.Utc>`min(${tables.mistakes.createdAt})`.mapWith(tables.mistakes.createdAt),
          lastAt: sql<DateTime.Utc>`max(${tables.mistakes.createdAt})`.mapWith(tables.mistakes.createdAt),
        })
        .from(tables.mistakes)
        .where(and(eq(tables.mistakes.method, method), eq(tables.mistakes.path, path))),
    ),
  );
  return { occasion, entry: { ...found, ...alike, latest } };
});
