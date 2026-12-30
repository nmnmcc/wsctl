/**
 * What happened, from all logs in one list: who did what, what other systems
 * were asked, which mails went out and came in, which work was given up, and
 * at what wsctl itself has failed. The ID of an
 * entry tells its age, whichever log it is from.
 */
import { and, eq, sql } from "drizzle-orm";
import { Array, Effect, HashMap, Option, Order, Stream, Struct } from "effect";

import { NotFound } from "#domain/Errors";
import { type CustomerId, EmailLogId, FailureId } from "#domain/Ids";
import {
  type ActivityEntry,
  doingsOf,
  type HistoryFilter,
  type HistoryPart,
  type RecordCounts,
  TimelineEntry,
  type TimelineFilter,
  TimelineKind,
  type TimelineRecord,
  type TimelineSelection,
  TimelineView,
} from "#domain/Logs";
import { RecordId, type RelatedKind } from "#domain/Matter";
import { type Page, pageOf } from "#domain/Page";
import { grants } from "#domain/Permission";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Failures from "./Failures.ts";
import * as Incoming from "./Incoming.ts";
import * as Logs from "./Logs.ts";
import * as Mails from "./Mails.ts";
import { asked } from "./Operation.ts";
import * as Search from "./Search.ts";
import * as Sight from "./Sight.ts";
import { self } from "./Staff.ts";

const latestFirst = Order.flip(Order.mapInput(Order.String, ({ id }: TimelineEntry) => id));

/** A part of one log, and how far back it reaches if the log has more. */
interface Read {
  readonly entries: ReadonlyArray<TimelineEntry>;
  readonly end: string | null;
}

const marked =
  <A>(mark: (entry: A) => TimelineEntry) =>
  <E, R>(part: Effect.Effect<Page<A, string>, E, R>) =>
    Effect.map(part, ({ entries, next }): Read => ({ entries: Array.map(entries, mark), end: next }));

/** A part of some logs, as one. Of what was done, only what is of some kinds, if any are named. */
const partOf = Effect.fnUntraced(function* (
  { before, ...filter }: TimelineFilter,
  kinds: ReadonlyArray<TimelineKind>,
  told?: Effect.Success<typeof Sight.ofDeeds>,
) {
  const { Activity, Call, Failure, Incoming: Arrived, Mail, Mistake } = TimelineEntry.cases;
  const since = before === undefined ? {} : { before };
  const wanted = { ...filter, ...since };
  const logs = {
    Activity: () => Logs.activities(wanted, told).pipe(marked((entry) => Activity.make(entry))),
    Call: () => Logs.calls(wanted).pipe(marked((entry) => Call.make(entry))),
    Mail: () => Mails.log(wanted).pipe(marked((entry) => Mail.make(entry))),
    Incoming: () => Incoming.list(wanted).pipe(marked((entry) => Arrived.make(entry))),
    Failure: () =>
      Failures.logged({ ...filter, ...(before === undefined ? {} : { before: FailureId.make(before) }) }).pipe(
        marked((entry) => Failure.make(entry)),
      ),
    Mistake: () => Logs.mistakes(wanted).pipe(marked((entry) => Mistake.make(entry))),
  };
  const parts = yield* Effect.forEach(kinds, (kind) => logs[kind](), { concurrency: 3 });
  const all = Array.flatMap(parts, (part) => part.entries);
  const open = Array.flatMap(all, (entry) => (entry._tag === "Failure" ? [entry.id] : []));
  // Work that waits for somebody to look at it stands there as itself. That it has failed is said again once it is off
  // the list.
  const isSaid = ({ activity }: ActivityEntry) =>
    activity._tag === "JobFailed" && Array.contains(open, activity.failureId);
  const entries = Array.sort(
    Array.filter(all, (entry) => entry._tag !== "Activity" || !isSaid(entry)),
    latestFirst,
  );
  // Only as far back as every log was read. One that has more has entries among what is older.
  const ends = Array.flatMap(parts, ({ end }) => Array.fromNullishOr(end));
  const until = Array.isReadonlyArrayNonEmpty(ends) ? Array.max(ends, Order.String) : null;
  const page = pageOf(
    Array.filter(entries, ({ id }) => until === null || id >= until),
    filter,
  );
  const next = page.next ?? until;
  return { entries: page.entries, next: next === null ? null : RecordId.make(next) };
});

/** What not every log knows, and which do. */
const known = {
  actor: ["Activity"],
  adminId: ["Activity"],
  program: ["Activity"],
  area: ["Activity"],
  event: ["Activity"],
  network: ["Activity"],
  module: ["Call"],
  mailAccountId: ["Mail", "Incoming"],
} as const satisfies Partial<Record<keyof TimelineFilter, ReadonlyArray<TimelineKind>>>;

/** The logs that know of all that is asked. What was done went well. */
const kindsFor = (filter: TimelineFilter): ReadonlyArray<TimelineKind> =>
  Array.filter(
    TimelineKind.literals,
    (kind) =>
      (filter.kind === undefined || filter.kind === kind) &&
      (filter.only === undefined || kind !== "Activity") &&
      Array.every(Struct.keys(known), (name) => filter[name] === undefined || Array.contains(known[name], kind)),
  );

/** What happened to anything at all, the latest first. */
export const list = Effect.fn("Timeline.list")((filter: TimelineFilter) => partOf(filter, kindsFor(filter)));

/** So many are in one file. More of them are found by the days on which they happened. */
const most = 10_000;

/** The same one after the other, as far as one file goes. */
export const all = (filter: TimelineSelection) =>
  Stream.paginate(undefined, (before: RecordId | undefined) =>
    Effect.map(
      list({ ...filter, ...(before === undefined ? {} : { before }) }),
      ({ entries, next }) => [entries, Option.fromNullOr(next)] as const,
    ),
  ).pipe(Stream.take(most));

/** An entry of any log, with what else belongs to the same occasion. */
export const view = Effect.fn("Timeline.view")(function* (id: RecordId) {
  const { Activity, Call, Failure, Incoming: Arrived, Mail, Mistake } = TimelineView.cases;
  // No two entries have the same ID, whichever log they are of.
  const { entry, occasion } = yield* Effect.firstSuccessOf([
    Effect.map(Logs.activityOf(id), (found) => ({ ...found, entry: Activity.make(found.entry) })),
    Effect.map(Logs.callOf(id), (found) => ({ ...found, entry: Call.make(found.entry) })),
    Effect.map(Mails.logged(EmailLogId.make(id)), (found) => ({ ...found, entry: Mail.make(found.entry) })),
    Effect.map(Incoming.view(id), (found) => ({ ...found, entry: Arrived.make(found.entry) })),
    Effect.map(Failures.one(id), (found) => ({ ...found, entry: Failure.make(found.entry) })),
    Effect.map(Logs.mistakeOf(id), (found) => ({ ...found, entry: Mistake.make(found.entry) })),
  ]);
  const { entries } = occasion === null ? { entries: [] } : yield* list({ occasion });
  const related = Array.reverse(Array.filter(entries, (other) => other.id !== entry.id));
  return { entry, occasion: Array.isReadonlyArrayEmpty(related) ? null : occasion, related } satisfies TimelineRecord;
});

/**
 * What happened to one record, for whoever may see it. Whoever may not read
 * the logs learns what was done of the kinds of events that they may see, and
 * nothing of what other systems were asked or of what went wrong.
 */
export const of = Effect.fn("Timeline.of")(function* (
  kind: RelatedKind,
  id: string,
  { before, only, part }: HistoryFilter,
) {
  const { permissions } = yield* self;
  if (HashMap.isEmpty(yield* Search.shown(kind, [id]))) return yield* new NotFound();
  const filter = { about: id, ...(before === undefined ? {} : { before }) };
  const told = grants(permissions, "logs") ? undefined : yield* Sight.ofDeeds;
  if (part !== undefined) {
    return yield* partOf(filter, ["Activity"], (activity) =>
      and(told?.(activity), Logs.isAmong(doingsOf(part))(activity)),
    );
  }
  if (told !== undefined) return yield* partOf(filter, ["Activity"], told);
  return yield* partOf(filter, only === undefined ? kindsFor(filter) : ["Activity", "Mail", "Failure"]);
});

/** How much there is about a customer in each part of their records. */
export const counts = Effect.fn("Timeline.counts")(function* (id: CustomerId) {
  const { read } = yield* Database;
  const { permissions } = yield* self;
  const { activities, customerFiles, customerNotes, emailLogs, failures } = tables;
  yield* asked(read.query.customers.findFirst({ where: { id }, columns: { id: true } }));
  const told = grants(permissions, "logs") ? undefined : yield* Sight.ofDeeds;
  const isTheirs = yield* Sight.ofMails;
  const isMeant = yield* Logs.inLog({ about: id });
  const inPart = (part: HistoryPart) =>
    sql`count(*) filter (where ${Logs.isAmong(doingsOf(part))(activities.activity)})`.mapWith(Number);
  // Whoever does not read the logs has only what was done. Work that still waits for somebody stands there as itself.
  const isOpen = told === undefined ? yield* Failures.isMeant({ about: id }) : () => sql`false`;
  const waiting = read
    .select({ id: sql`${failures.id}::text` })
    .from(failures)
    .where(isOpen(failures));
  const isSaid = sql`${activities.activity} ->> '_tag' = 'JobFailed' and ${activities.activity} ->> 'failureId' in (${waiting})`;
  const [found] = yield* read
    .select({
      done: sql`count(*) filter (where not (${isSaid}))`.mapWith(Number),
      tickets: inPart("tickets"),
      billing: inPart("billing"),
      access: inPart("access"),
    })
    .from(activities)
    .where(and(isMeant(activities, sql`''`), told?.(activities.activity)));
  const { done, ...parts } = found ?? { done: 0, tickets: 0, billing: 0, access: 0 };
  const others =
    told === undefined
      ? (yield* read.$count(emailLogs, and(isMeant(emailLogs, sql`''`), isTheirs(emailLogs)))) +
        (yield* read.$count(failures, isOpen(failures)))
      : 0;
  return {
    all: done + others,
    ...parts,
    mails: yield* read.$count(emailLogs, and(eq(emailLogs.customerId, id), isTheirs(emailLogs))),
    notes: yield* read.$count(customerNotes, eq(customerNotes.customerId, id)),
    files: yield* read.$count(customerFiles, eq(customerFiles.customerId, id)),
  } satisfies RecordCounts;
});
