/** The systems that wsctl depends on: what takes connections at the servers, their panels, and every other connection. */
import { and, desc, eq, gte, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { Array, DateTime, Effect, Number, Option, Struct } from "effect";

import type { ServerId } from "#domain/Ids";
import { type Slot, slotAt, slotMillis, slotsShown, type SystemView } from "#domain/Systems";

import * as Connections from "./Connections.ts";
import { beyond } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { naming } from "./database/Search.ts";
import * as HealthNotes from "./HealthNotes.ts";
import { inquiry, Office, onItsOwn } from "./Operation.ts";
import * as Provisioning from "./Provisioning.ts";
import * as Watching from "./Watching.ts";

const { moduleLogs, servers, serverSoundings } = tables;

const slotOf = (createdAt: AnyPgColumn): SQL<number> =>
  sql<number>`floor(extract(epoch from ${createdAt}) * 1000 / ${sql.raw(`${slotMillis}`)})::int`;

/** What was asked of the panel of each server since a moment, and what the last answer was. */
const panels = Effect.fnUntraced(function* (from: DateTime.Utc) {
  const { read } = yield* Database;
  const isAbout = and(
    eq(servers.module, moduleLogs.module),
    sql`${moduleLogs.names} ? ${servers.id}::text`,
    gte(moduleLogs.createdAt, from),
  );
  const stretch = slotOf(moduleLogs.createdAt).as("stretch");
  const calls = yield* read
    .select({
      of: servers.id,
      when: stretch,
      worked: Connections.often(sql`not ${Connections.isUnanswered}`),
      failed: Connections.often(Connections.isUnanswered),
    })
    .from(moduleLogs)
    .innerJoin(servers, isAbout)
    .groupBy(servers.id, stretch);
  const latest = yield* read
    .selectDistinctOn([servers.id], {
      of: servers.id,
      at: moduleLogs.createdAt,
      took: moduleLogs.took,
      response: moduleLogs.response,
      isUnanswered: sql<boolean>`${Connections.isUnanswered}`,
    })
    .from(moduleLogs)
    .innerJoin(servers, isAbout)
    .orderBy(servers.id, desc(moduleLogs.id));
  return (id: ServerId) => ({
    calls: Array.filter(calls, ({ of }) => of === id),
    last: Array.findFirst(latest, ({ of }) => of === id),
  });
});

const soundings = Effect.fnUntraced(function* (first: number) {
  const { read } = yield* Database;
  return yield* read
    .select()
    .from(serverSoundings)
    .where(gte(serverSoundings.slot, first))
    .orderBy(serverSoundings.slot);
});

interface Stretch {
  readonly when: number;
  readonly worked: number;
  readonly failed: number;
}

/** How the day went that begins with a half hour. */
const dayOf = (first: number, went: ReadonlyArray<Stretch>): Pick<SystemView, "asked" | "missed" | "slots"> => {
  const missed = Number.sumAll(Array.map(went, Struct.get("failed")));
  return {
    slots: Array.makeBy(slotsShown, (index): Slot => {
      const then = Array.filter(went, ({ when }) => when === first + index);
      if (Array.some(then, ({ failed }) => failed > 0)) return "silent";
      return Array.some(then, ({ worked }) => worked > 0) ? "answered" : "unasked";
    }),
    asked: missed + Number.sumAll(Array.map(went, Struct.get("worked"))),
    missed,
  };
};

/** The half hour with which the day begins that is shown, and its moment. */
const begin = Effect.map(Office, ({ now }) => {
  const first = slotAt(now) + 1 - slotsShown;
  return { first, from: DateTime.makeUnsafe(first * slotMillis) };
});

type Answered = SystemView["answered"];

/** The one of two answers that came last. */
const later = (one: Answered, other: Answered): Answered =>
  one === null || (other !== null && DateTime.isGreaterThan(other.at, one.at)) ? other : one;

const atServers = Effect.fnUntraced(function* (where: { readonly id?: ServerId }) {
  // The hours that are shown go on by themselves, and what is written of the servers every minute is not among what
  // `Changes` knows of.
  yield* beyond;
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { first, from } = yield* begin;
  const panelOf = yield* panels(from);
  const sounded = yield* soundings(first);
  const found = yield* read.query.servers.findMany({
    where,
    columns: { id: true, name: true, module: true },
    with: { answers: { orderBy: { check: "asc" } } },
    orderBy: { name: "asc" },
  });
  return Array.flatMap(found, ({ answers, id, module, name }): ReadonlyArray<SystemView> => {
    const checked = Array.map(settings.watchServers ? answers : [], ({ check, isAnswering }) => {
      const own = Array.filter(sounded, (one) => one.serverId === id && one.check === check);
      return {
        check,
        state: isAnswering === null ? null : isAnswering ? ("good" as const) : ("failing" as const),
        answered: Option.getOrNull(Option.map(Array.last(own), ({ at, took }) => ({ at, took }))),
        went: Array.map(own, ({ answered: worked, missed: failed, slot: when }) => ({ when, worked, failed })),
      };
    });
    const panel = Option.getOrNull(Array.findFirst(checked, ({ check }) => check === "panel"));
    const others = Array.filter(checked, ({ check }) => check !== "panel");
    const { calls, last } = panelOf(id);
    const called = Option.getOrNull(last);
    return [
      {
        what: { _tag: "Panel", id, name, module },
        // It can take connections and refuse wsctl, and not take any while nobody needs it.
        state:
          called?.isUnanswered === true || panel?.state === "failing"
            ? "failing"
            : (panel?.state ?? (called === null ? null : "good")),
        trouble: called?.isUnanswered === true ? called.response : null,
        secretEndsOn: null,
        answered: later(called === null ? null : Struct.pick(called, ["at", "took"]), panel?.answered ?? null),
        ...dayOf(first, [...calls, ...(panel?.went ?? [])]),
      },
      ...Array.map(others, ({ answered, check, state, went }): SystemView => ({
        what: { _tag: "Server", id, name, check },
        state,
        trouble: null,
        secretEndsOn: null,
        answered,
        ...dayOf(first, went),
      })),
    ];
  });
});

/** The panel of a server, and what else takes connections there. */
export const ofServer = Effect.fn("Systems.ofServer")((id: ServerId) => atServers({ id }));

/** When the panel of a server did not answer the last time, as the log has it, and since when it does again. */
export const outageOf = Effect.fn("Systems.outageOf")(function* (id: ServerId) {
  const { read } = yield* Database;
  const [last, before] = yield* read.query.activities.findMany({
    columns: { activity: true, createdAt: true },
    where: {
      RAW: ({ activity, names }) =>
        sql`${naming(names, [id])} and ${activity} ->> '_tag' in ('ServerSilent', 'ServerAnswering')
          and ${activity} -> 'checks' ? 'panel'`,
    },
    orderBy: { id: "desc" },
    limit: 2,
  });
  if (last === undefined) return null;
  if (last.activity._tag === "ServerSilent") return { from: last.createdAt, until: null };
  return before?.activity._tag === "ServerSilent" ? { from: before.createdAt, until: last.createdAt } : null;
});

/** Whether the panel of a server did what it was asked the last time that it did not refuse something. */
export const isLettingIn = Effect.fn("Systems.isLettingIn")(function* (id: ServerId) {
  const { read } = yield* Database;
  const last = yield* read.query.moduleLogs.findFirst({
    columns: { failed: true },
    // That it does not answer says nothing of the secret.
    where: { RAW: (call) => sql`(${naming(call.names, [id])} and not ${Connections.gotNoAnswer(call)})` },
    orderBy: { id: "desc" },
  });
  return last !== undefined && !last.failed;
});

/**
 * Looks at all of them at once, and at what wsctl itself stands on. What is found is kept with each, and none that cannot be
 * asked keeps another from it.
 */
export const check = Effect.gen(function* () {
  yield* Watching.run;
  yield* HealthNotes.look;
  const all = yield* inquiry(Database.use(({ read }) => read.query.servers.findMany({ columns: { id: true } })));
  yield* Effect.forEach(all, ({ id }) => onItsOwn(Provisioning.connection(id), "The panel of a server was not asked"), {
    concurrency: 4,
    discard: true,
  });
  yield* Connections.testAll;
}).pipe(Effect.withSpan("Systems.check"));

/** All that are in use, the servers first. */
export const list = Effect.gen(function* () {
  const { first, from } = yield* begin;
  const wentFor = yield* Connections.happened(from, slotOf);
  const connections = Array.flatMap(yield* Connections.standing, ({ answered, secretEndsOn, state, trouble, what }) =>
    // Applications need wsctl, and not the other way round, and nothing depends on what wsctl never speaks to.
    state === "off" || state === "on" || what._tag === "Application"
      ? []
      : [{ what, state, trouble, secretEndsOn, answered, ...dayOf(first, wentFor(what)) } satisfies SystemView],
  );
  return [...(yield* atServers({})), ...connections];
}).pipe(Effect.withSpan("Systems.list"));
