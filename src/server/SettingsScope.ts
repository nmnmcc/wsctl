/** What the rules of the operator are about, counted as it is now. */
import { and, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { SettingsScope } from "#domain/SettingsScope";
import { ComingDomainStatus, LiveDomainStatus } from "#domain/Vocabulary";

import { silentAt } from "./Automation.ts";
import * as Credits from "./Credits.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Extensions from "./Extensions.ts";
import { Office } from "./Operation.ts";
import * as OrderList from "./OrderList.ts";
import * as SecondSteps from "./SecondSteps.ts";

const { customers, domains, payMethods, ticketStatuses, tickets } = tables;

const those = (which: SQL | undefined) => sql<number>`count(*) filter (where ${which})::int`;

const ticketsNow = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now, settings } = yield* Office;
  const { meaning } = ticketStatuses;
  const [found] = yield* read
    .select({
      open: those(ne(meaning, "done")),
      waiting: those(eq(meaning, "waiting")),
      closing: those(and(eq(meaning, "resting"), silentAt(DateTime.add(now, { days: 1 }), settings)(tickets))),
    })
    .from(tickets)
    .innerJoin(ticketStatuses, eq(ticketStatuses.id, tickets.status));
  const counted = yield* read.query.counters.findFirst({ where: { name: "ticket" }, columns: { last: true } });
  return { open: 0, waiting: 0, closing: 0, ...found, next: (counted?.last ?? 0) + 1 };
});

export const view = Effect.gen(function* () {
  const { read } = yield* Database;
  const { credit, customers: holders } = yield* Credits.sums;
  const { pending } = yield* OrderList.counts({});
  const [paying] = yield* read
    .select({ count: sql<number>`count(distinct ${payMethods.customerId})::int` })
    .from(payMethods);
  return {
    security: yield* SecondSteps.shares,
    accounts: {
      readers: yield* read.$count(customers, and(ne(customers.marketing, "none"), ne(customers.status, "closed"))),
    },
    invoices: { holders, credit, payers: paying?.count ?? 0 },
    services: { pending },
    support: yield* ticketsNow,
    domains: {
      extensions: yield* Extensions.countSold,
      live: yield* read.$count(domains, inArray(domains.status, LiveDomainStatus.literals)),
      coming: yield* read.$count(domains, inArray(domains.status, ComingDomainStatus.literals)),
    },
  } satisfies SettingsScope;
}).pipe(Effect.withSpan("SettingsScope.view"));
