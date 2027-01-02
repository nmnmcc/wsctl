/**
 * Which tickets whoever acts may see, for everything that has tickets beside itself or that is given one by its ID:
 * invoices, orders, projects, articles, services. Whoever may look at no tickets sees none there, whoever works for some
 * departments sees theirs, and what wsctl does by itself it does with any.
 */
import { type SQL, sql } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import type { TicketId } from "#domain/Ids";

import { Actor } from "./Actor.ts";
import { Database } from "./database/Database.ts";
import { tickets } from "./database/schema/index.ts";
import { given } from "./database/Search.ts";
import { permitted } from "./Staff.ts";
import { colleague, isSeenBy } from "./Support.ts";

type Ticket = typeof tickets;

/** As a condition on the table that is read. */
export const isSeen = Effect.gen(function* () {
  const may = yield* permitted;
  const isTheirs: (ticket: Ticket) => SQL | undefined = !may("support")
    ? () => sql`false`
    : (yield* Actor)._tag === "System"
      ? () => undefined
      : isSeenBy(yield* colleague);
  return isTheirs;
});

/** As a part of what is asked for. */
export const seen = Effect.map(isSeen, (isTheirs) => ({ RAW: (ticket: Ticket) => given(isTheirs(ticket)) }));

/** As a condition on the table of tickets itself. */
export const ticketsSeen = Effect.map(isSeen, (isTheirs) => isTheirs(tickets));

/** Those of some tickets that they may see. */
export const among = Effect.fn("TicketSight.among")(function* (ids: ReadonlyArray<TicketId>) {
  if (Array.isReadonlyArrayEmpty(ids)) return [];
  const { read } = yield* Database;
  const found = yield* read.query.tickets.findMany({
    where: { id: { in: [...ids] }, ...(yield* seen) },
    columns: { id: true },
  });
  return Array.map(found, Struct.get("id"));
});
