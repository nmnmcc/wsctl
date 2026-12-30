/**
 * What services use of their servers, kept day by day. The panel of each is
 * asked: once a day, and several times where something is paid for by how much
 * of it is used. What a panel does not tell is not kept.
 */
import { and, asc, between, countDistinct, desc, eq, exists, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, Cause, DateTime, Effect, Number, Option, Predicate, Record, Ref, Result, Struct } from "effect";

import type { CustomerSession } from "#domain/Access";
import * as CalendarDate from "#domain/CalendarDate";
import type { Refused } from "#domain/Errors";
import type { ServerId, ServiceId } from "#domain/Ids";
import { measures } from "#domain/Metering";
import type { Cell } from "#domain/Reports";
import type { HeldData, Reading, Usage, UsageDay, UsageHistory, UsageMonth } from "#domain/Services";
import type { Span } from "#domain/Spans";
import { LiveServiceStatus, Metric, RunningServiceStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { askUsage } from "./Jobs.ts";
import type { ModuleError } from "./modules/ModuleError.ts";
import { inquiry, Office, office, operation } from "./Operation.ts";
import * as OwnFiles from "./OwnFiles.ts";
import * as Provisioning from "./Provisioning.ts";
import * as Services from "./Services.ts";
import { troubleOf } from "./Trouble.ts";

type Kept = typeof tables.usageDays.$inferSelect;

/** What a panel told, of what goes through what its counter showed. */
const usageIn = (told: ReadonlyArray<Pick<Kept, "amount" | "counter" | "metric" | "quota">>): Usage => {
  const nothing: Usage = {};
  return Array.reduce(told, nothing, (usage, { amount, counter, metric, quota }) => ({
    ...usage,
    [metric]: { used: counter ?? amount, limit: quota },
  }));
};

/** The days of a span on which a service was asked, the earliest first. */
export const during = Effect.fn("Usage.during")(function* (serviceId: ServiceId, { from, until }: Span) {
  const { read } = yield* Database;
  const { usageDays } = tables;
  const rows = yield* read
    .select()
    .from(usageDays)
    .where(and(eq(usageDays.serviceId, serviceId), between(usageDays.day, from, until)))
    .orderBy(asc(usageDays.day));
  return Array.map(Record.values(Array.groupBy(rows, ({ day }) => day)), (told): UsageDay => ({
    day: told[0].day,
    ...usageIn(told),
  }));
});

/** What a service used on each of the last 30 days on which its panel was asked. */
export const lately = Effect.fn("Usage.lately")(function* (serviceId: ServiceId) {
  const { today } = yield* Office;
  yield* Services.subjectOf(serviceId);
  return yield* during(serviceId, { from: CalendarDate.addDays(today, -29), until: today });
});

/** The first day of the eleventh month before this one. */
const yearAgo = Effect.map(Office, ({ today }) => CalendarDate.addMonths(today, -11, 1));

/** What some days come to: all that went through, and what was there at last. */
const inMonth = (days: ReadonlyArray<Pick<Kept, "amount" | "metric">>): UsageMonth["used"] =>
  Record.map(measures, ({ comesTo }, metric) => {
    const amounts = Array.flatMap(days, (day) => (day.metric === metric ? [day.amount] : []));
    return Array.isReadonlyArrayNonEmpty(amounts)
      ? comesTo === "sum"
        ? Number.sumAll(amounts)
        : Array.lastNonEmpty(amounts)
      : null;
  });

/** What the panel of a service has of it, as it told last. */
export const heldBy = Effect.fn("Usage.heldBy")(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  const { usageDays } = tables;
  const told = yield* read
    .selectDistinctOn([usageDays.metric], { metric: usageDays.metric, amount: usageDays.amount })
    .from(usageDays)
    .where(and(eq(usageDays.serviceId, serviceId), inArray(usageDays.metric, ["disk", "mailboxes"])))
    .orderBy(asc(usageDays.metric), desc(usageDays.day));
  const last = (metric: Metric) =>
    Option.getOrNull(
      Option.map(
        Array.findFirst(told, (each) => each.metric === metric),
        ({ amount }) => amount,
      ),
    );
  return { diskMegabytes: last("disk"), mailboxes: last("mailboxes") } satisfies HeldData;
});

/** What a service of the account uses, and has used in the last twelve months. */
export const history = Effect.fn("Usage.history")(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  yield* Services.serviceOf(serviceId);
  const days = yield* read.query.usageDays.findMany({
    where: { serviceId, day: { gte: yield* yearAgo } },
    orderBy: { day: "asc" },
  });
  const newest = Array.getSomes(
    Array.map(Metric.literals, (metric) => Array.findLast(days, (day) => day.metric === metric)),
  );
  return {
    last: Array.isReadonlyArrayNonEmpty(newest)
      ? { readAt: Array.max(Array.map(newest, Struct.get("readAt")), DateTime.Order), ...usageIn(newest) }
      : null,
    months: Array.map(
      Record.values(Array.groupBy(days, ({ day }) => CalendarDate.startOfMonth(day))),
      (month): UsageMonth => ({ from: month[0].day, used: inMonth(month) }),
    ),
  } satisfies UsageHistory;
});

const told = (reading: Reading | undefined): Cell =>
  reading === undefined ? { _tag: "Nothing" } : { _tag: "Count", value: reading.used };

/** The same day by day, as a file for a spreadsheet. */
export const file = Effect.fn("Usage.file")(function* (session: CustomerSession, serviceId: ServiceId) {
  const { today } = yield* Office;
  yield* Services.serviceOf(serviceId);
  const days = yield* during(serviceId, { from: yield* yearAgo, until: today });
  return yield* OwnFiles.table(session, "usage", ["day", ...Metric.literals], () =>
    Array.map(days, ({ day, ...usage }) => ({
      day: { _tag: "Day", value: day },
      ...Record.map(measures, (_, metric) => told(usage[metric])),
    })),
  );
});

/** Writes down that nobody can tell what services use, and why. It stays known since when. */
const miss = Effect.fnUntraced(function* (ids: ReadonlyArray<ServiceId>, cause: Cause.Cause<unknown>) {
  if (!Array.isReadonlyArrayNonEmpty(ids)) return;
  const writer = yield* Writer;
  const { now: since } = yield* Office;
  const trouble = troubleOf(cause);
  const { unreadServices: unread } = tables;
  yield* writer
    .insert(unread)
    .values(Array.map(ids, (serviceId) => ({ serviceId, since, trouble })))
    .onConflictDoUpdate({ target: unread.serviceId, set: { trouble } });
});

/** How many accounts of a server are asked about at the same time. */
const together = 4;

/**
 * Asks the panel of a server what each of its services uses, and keeps that.
 * One that it does not tell of keeps no other from it. If the panel does not
 * answer at all, nobody is asked for the rest, and all of it is tried again.
 */
export const readServer = Effect.fn("Usage.readServer")(function* (serverId: ServerId) {
  const { read } = yield* Database;
  const found = yield* inquiry(
    read.query.services.findMany({
      where: {
        serverId,
        OR: [
          { status: { in: [...RunningServiceStatus.literals] } },
          { status: { in: [...LiveServiceStatus.literals] }, meters: { endsOn: { isNull: true } } },
        ],
      },
      columns: { id: true, customerId: true },
      with: { meters: { where: { endsOn: { isNull: true } }, columns: { id: true } } },
      orderBy: { id: "asc" },
    }),
  );
  const missed = ({ id }: (typeof found)[number], error: ModuleError | Refused) =>
    operation(miss([id], Cause.fail(error)));
  // What a panel has no word for is only missed where it costs something.
  const missedIfCounted = (service: (typeof found)[number], error: ModuleError | Refused) =>
    Array.isReadonlyArrayNonEmpty(service.meters) ? missed(service, error) : Effect.void;
  yield* Effect.forEach(
    found,
    (service) =>
      Provisioning.measure(service).pipe(
        Effect.catchTags({
          NotFound: () => Effect.void,
          // It may have ended since the list was made.
          Refused: (error) => (error.rule === "service_not_active" ? Effect.void : missedIfCounted(service, error)),
          ModuleError: (error) =>
            error.reason === "Unreachable"
              ? Effect.fail(error)
              : error.reason === "Unsupported"
                ? missedIfCounted(service, error)
                : missed(service, error),
        }),
      ),
    { concurrency: together, discard: true },
  ).pipe(Effect.tapError((error) => operation(miss(Array.map(found, Struct.get("id")), Cause.fail(error)))));
});

/** The servers of services of which something is paid for by how much of it is used. */
export const metered = Effect.gen(function* () {
  const { read } = yield* Database;
  const { meters, services } = tables;
  const found = yield* read
    .selectDistinct({ id: services.serverId })
    .from(services)
    .innerJoin(meters, and(eq(meters.serviceId, services.id), isNull(meters.endsOn)))
    .where(inArray(services.status, LiveServiceStatus.literals));
  return Array.filterMap(found, ({ id }) => Result.fromNullishOr(id, () => undefined));
}).pipe(Effect.withSpan("Usage.metered"));

/** How many hours lie between two readings of what costs something. */
const every = 4;

/**
 * Has what costs something read again and again. Counters begin anew at
 * midnight at the end of a month, and what they said last is lost with that, so
 * one of the readings is in the hour before.
 */
export const orderReadings = Effect.map(Ref.make<string | null>(null), (last) =>
  Effect.gen(function* () {
    const { now, settings, today } = yield* office;
    const hour = DateTime.getPart(DateTime.setZone(now, settings.timeZone), "hour");
    const turn = `${today} ${Math.floor((hour + 1) / every)}`;
    if ((yield* Ref.get(last)) === turn) return;
    yield* operation(Effect.flatMap(metered, Effect.forEach(askUsage, { discard: true })));
    yield* Ref.set(last, turn);
  }).pipe(Effect.withSpan("Usage.orderReadings")),
);

/** For how many days nobody has to tell what costs something. */
const patience = 2;

/** The number of services of which nobody has told lately how much of what costs something they use, if any cost that. */
export const untold = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { meters, services, usageDays } = tables;
  const day = CalendarDate.addDays(today, -patience);
  const earlier = alias(meters, "earlier");
  const isSame = ({ metric, serviceId }: typeof earlier | typeof usageDays) =>
    and(eq(serviceId, meters.serviceId), eq(metric, meters.metric));
  const isDue = exists(
    read
      .select({ one: sql`1` })
      .from(earlier)
      .where(and(isSame(earlier), lt(earlier.startsOn, day))),
  );
  const isTold = exists(
    read
      .select({ one: sql`1` })
      .from(usageDays)
      .where(and(isSame(usageDays), gte(usageDays.day, day))),
  );
  const [found] = yield* read
    .select({
      all: countDistinct(meters.serviceId),
      untold: sql`count(distinct ${meters.serviceId}) filter (where ${isDue} and not ${isTold})`.mapWith(
        globalThis.Number,
      ),
    })
    .from(meters)
    .innerJoin(services, eq(services.id, meters.serviceId))
    .where(isNull(meters.endsOn));
  return found === undefined || found.all === 0 ? null : found.untold;
}).pipe(Effect.withSpan("Usage.untold"));

/** Whether nobody could tell what a service uses when its panel was asked last. */
export const silence = Effect.fn("Usage.silence")(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  const found = yield* read.query.unreadServices.findFirst({ where: { serviceId } });
  return Predicate.isUndefined(found) ? null : Struct.pick(found, ["since", "trouble"]);
});
