/** What the conditions of hooks, rules and lists name, as a record that goes leaves another in its place. */
import { and, count, eq, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { Effect, Number } from "effect";

import type { Uses } from "#domain/Uses";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";

const { hooks, savedViews, ticketMergerRecords, ticketMergers, ticketPlans, ticketRules, tickets } = tables;

/** Whether some JSON names `id`. IDs are the same nowhere else, whatever kind of record they are of. */
const isNamed = (json: AnyPgColumn, id: string) =>
  sql<boolean>`position(to_jsonb(${id}::text)::text in ${json}::text) > 0`;

/** What names `id`: tickets by the column `held`, rules and plans in what they do as well. */
export const uses = Effect.fnUntraced(function* (
  id: string,
  { held, planned, ruled }: { readonly held: AnyPgColumn; readonly planned: AnyPgColumn; readonly ruled: AnyPgColumn },
) {
  const { read } = yield* Database;
  const [found] = yield* read
    .select({ tickets: count(), open: sql`count(*) filter (where ${tickets.closedAt} is null)`.mapWith(Number.Number) })
    .from(tickets)
    .where(eq(held, id));
  return {
    tickets: found?.tickets ?? 0,
    open: found?.open ?? 0,
    rules: yield* read.$count(ticketRules, or(eq(ruled, id), isNamed(ticketRules.conditions, id))),
    plans: yield* read.$count(ticketPlans, and(eq(planned, id), eq(ticketPlans.state, "planned"))),
    hooks: yield* read.$count(hooks, isNamed(hooks.conditions, id)),
    views: yield* read.$count(savedViews, isNamed(savedViews.conditions, id)),
  } satisfies Uses;
});

/** Names `successor` wherever a condition names `id`, or a ticket did that is a part of another one for now. */
export const replace = Effect.fnUntraced(function* (id: string, successor: string) {
  const writer = yield* Writer;
  const renamed = (json: AnyPgColumn) =>
    sql`replace(${json}::text, to_jsonb(${id}::text)::text, to_jsonb(${successor}::text)::text)::jsonb`;
  yield* Effect.forEach(
    [hooks, savedViews, ticketRules],
    (table) =>
      writer
        .update(table)
        .set({ conditions: renamed(table.conditions) })
        .where(isNamed(table.conditions, id)),
    { discard: true },
  );
  const { former } = ticketMergers;
  yield* writer
    .update(ticketMergers)
    .set({ former: renamed(former) })
    .where(isNamed(former, id));
  const { became, was } = ticketMergerRecords;
  yield* writer
    .update(ticketMergerRecords)
    .set({ was: renamed(was), became: renamed(became) })
    .where(or(isNamed(was, id), isNamed(became, id)));
});
