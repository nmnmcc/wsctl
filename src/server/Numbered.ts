/** Finds what people know by its number. */
import { and, desc, eq, isNotNull, or, type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Effect, HashMap } from "effect";

import type { Numbered, NumberedKind } from "#domain/Numbered";
import { grants } from "#domain/Permission";
import { needsOfHit } from "#domain/Search";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { first } from "./Operation.ts";
import * as Search from "./Search.ts";
import { self } from "./Staff.ts";

const { customers, invoices, orders, quotes, ticketAliases, tickets } = tables;

/** Most numbers are texts. The database takes no notice of the cast then. */
const is = (column: PgColumn, number: string) => eq(sql`${column}::text`, number);

/** Where the number of each kind is, and which of them had another one before. */
const kinds: Readonly<Record<NumberedKind, { readonly column: PgColumn; readonly had?: (number: string) => SQL }>> = {
  Customer: { column: customers.number },
  Order: { column: orders.number },
  Invoice: { column: invoices.number, had: (number) => is(invoices.proforma, number) },
  Quote: { column: quotes.number },
  Ticket: {
    column: tickets.number,
    had: (number) =>
      sql`exists (select from ${ticketAliases} where ${ticketAliases.ticketId} = ${tickets.id} and ${is(ticketAliases.number, number)})`,
  },
};

/** What has a number, and which number the newest of its kind has. */
export const find = Effect.fn("Numbered.find")(function* (kind: NumberedKind, number: string) {
  const { read } = yield* Database;
  const { permissions } = yield* self;
  if (!grants(permissions, needsOfHit[kind])) return { id: null, latest: null } satisfies Numbered;
  const { table } = Search.places[kind];
  const { column, had } = kinds[kind];
  const found = yield* first(
    read
      .select({ id: sql<string>`${table.id}` })
      .from(table)
      .where(or(is(column, number), had?.(number)))
      .limit(1),
  );
  const seen = found === undefined ? HashMap.empty() : yield* Search.shown(kind, [found.id]);
  const newest = yield* first(
    read
      .select({ number: sql<string>`${column}::text` })
      .from(table)
      .where(and(isNotNull(column), yield* Search.seenOf(kind)))
      .orderBy(desc(table.id))
      .limit(1),
  );
  return {
    id: found !== undefined && HashMap.has(seen, found.id) ? found.id : null,
    latest: newest?.number ?? null,
  } satisfies Numbered;
});
