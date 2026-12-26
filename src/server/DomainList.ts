/** The domains of all customers, as staff look for them: whose they are, when they expire, and what is wrong with them. */
import { and, desc, eq, inArray, lt, lte, or, type SQL, sql } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import {
  type DomainCounts,
  type DomainCountsFilter,
  DomainSequence,
  type DomainStanding,
  soonDays,
  type StaffDomainFilter,
} from "#domain/Domains";
import { LateStage } from "#domain/Extensions";
import { size } from "#domain/Page";

import { Database } from "./database/Database.ts";
import { ordered } from "./database/Ordered.ts";
import * as tables from "./database/schema/index.ts";
import { matching, searchable } from "./database/Search.ts";
import * as Domains from "./Domains.ts";
import { dayNumber } from "./InvoiceList.ts";
import { Office } from "./Operation.ts";

const { customers, domainFindings, domains } = tables;

/** What is true of the domains that stand so. */
const standing = (now: DomainStanding, today: CalendarDate.CalendarDate): SQL | undefined => {
  if (now === "expiring") {
    return and(eq(domains.status, "active"), lte(domains.expiresOn, CalendarDate.addDays(today, soonDays)));
  }
  if (now === "late") return inArray(domains.status, LateStage.literals);
  if (now === "differing") {
    return sql`exists (select from ${domainFindings}
      where ${domainFindings.domainId} = ${domains.id} and not ${domainFindings.isTaken})`;
  }
  return eq(domains.status, now);
};

type DomainSelection = Omit<StaffDomainFilter, "before" | "order">;

/** What a filter asks of domains. */
const meant = Effect.fnUntraced(function* (filter: DomainSelection) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { customerId, endsBefore, orderId, registrar, renewal, search, status } = filter;
  const theirs = matching(search, searchable.customer(customers));
  return and(
    customerId === undefined ? undefined : eq(domains.customerId, customerId),
    orderId === undefined ? undefined : eq(domains.orderId, orderId),
    registrar === undefined ? undefined : eq(domains.registrar, registrar),
    renewal === undefined ? undefined : eq(domains.autoRenew, renewal === "automatic"),
    status === undefined ? undefined : standing(status, today),
    endsBefore === undefined
      ? undefined
      : or(
          inArray(domains.status, LateStage.literals),
          and(eq(domains.status, "active"), eq(domains.autoRenew, false), lt(domains.expiresOn, endsBefore)),
        ),
    theirs === undefined
      ? undefined
      : or(
          matching(search, searchable.domain(domains)),
          inArray(domains.customerId, read.select({ id: customers.id }).from(customers).where(theirs)),
        ),
  );
});

/** The IDs of the domains that match, for a query about something else of them. */
export const thoseThatMatch = Effect.fn("DomainList.thoseThatMatch")(function* (filter: DomainSelection) {
  const { read } = yield* Database;
  return read
    .select({ id: domains.id })
    .from(domains)
    .where(yield* meant(filter));
});

/** The same as they are, those of the latest first. */
export const idsOf = Effect.fn("DomainList.idsOf")(function* (filter: DomainSelection, most: number) {
  const found = yield* thoseThatMatch(filter);
  return yield* found.orderBy(desc(domains.id)).limit(most);
});

/** How many domains match in each part of the list. */
export const counts = Effect.fn("DomainList.counts")(function* (filter: DomainCountsFilter) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const inPart = (part: DomainStanding) =>
    sql<number>`count(*) filter (where ${standing(part, today)})`.mapWith(Number);
  const [found] = yield* read
    .select({
      all: sql<number>`count(*)`.mapWith(Number),
      active: inPart("active"),
      expiring: inPart("expiring"),
      late: inPart("late"),
      differing: inPart("differing"),
    })
    .from(domains)
    .where(yield* meant(filter));
  return found ?? ({ all: 0, active: 0, expiring: 0, late: 0, differing: 0 } satisfies DomainCounts);
});

/** The domains that match, in the order that staff ask for. */
export const list = Effect.fn("DomainList.list")(function* (filter: StaffDomainFilter) {
  const { read } = yield* Database;
  const sequence = ordered(DomainSequence, filter, domains.id, {
    added: null,
    name: domains.name,
    customer: customers.name,
    // What has no day yet comes after all others.
    expiresOn: sql`coalesce(${dayNumber(domains.expiresOn)}, 1e6)`,
  });
  const found = yield* read
    .select({ id: domains.id, place: sequence.place })
    .from(domains)
    .innerJoin(customers, eq(customers.id, domains.customerId))
    .where(and(sequence.where, yield* meant(filter)))
    .orderBy(...sequence.orderBy)
    .limit(size + 1);
  const { entries, next } = sequence.partOf(found);
  const those = yield* Domains.staffThose(Array.map(entries, Struct.get("id")));
  return {
    entries: Array.flatMap(entries, ({ id }) => Array.filter(those, (domain) => domain.id === id)),
    next,
  };
});
