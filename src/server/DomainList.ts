/** The domains of all customers, as staff look for them: whose they are, when they expire, and what is wrong with them. */
import { and, asc, desc, eq, inArray, lt, lte, or, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { Array, Effect, Option, pipe, Predicate, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import {
  type DomainCounts,
  type DomainCountsFilter,
  DomainSequence,
  type DomainStanding,
  ListedName,
  soonDays,
  type StaffDomainFilter,
  type DomainsWanted,
} from "#domain/Domains";
import { LateStage } from "#domain/Extensions";
import type { DomainId, ServiceId } from "#domain/Ids";
import { oneMore } from "#domain/Page";

import { Database } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import { ordered } from "./database/Ordered.ts";
import * as tables from "./database/schema/index.ts";
import { matching, searchable } from "./database/Search.ts";
import * as Domains from "./Domains.ts";
import * as Hosted from "./Hosted.ts";
import { dayNumber } from "./InvoiceList.ts";
import { Office } from "./Operation.ts";
import { changedOf } from "./Since.ts";

const { customers, domainFindings, domains, services } = tables;

const nothing = sql`false`;

/** What is true of the domains that stand so. */
const standing = (now: DomainStanding, today: CalendarDate.CalendarDate): SQL | undefined => {
  if (now === "expiring") {
    return and(eq(domains.status, "active"), lte(domains.expiresOn, CalendarDate.addDays(today, soonDays)));
  }
  if (now === "late") return inArray(domains.status, LateStage.literals);
  if (now === "differing") {
    return sql`exists (select from ${domainFindings}
      where ${domainFindings.domainId} = ${domains.id} and ${domainFindings.side} is null)`;
  }
  if (now === "elsewhere") return Hosted.isElsewhere.domain;
  if (now === "unsafe") return Hosted.isUnsafe.domain;
  if (now === "external") return nothing;
  return eq(domains.status, now);
};

/** What is true of the names from elsewhere that stand so. Nobody knows when they expire, or anything else of them. */
const standingOutside = (now: DomainStanding): SQL => {
  if (now === "elsewhere") return Hosted.isElsewhere.service;
  if (now === "unsafe") return Hosted.isUnsafe.service;
  return now === "external" ? sql`true` : nothing;
};

type DomainSelection = Omit<StaffDomainFilter, "before" | "order">;

/** What a filter asks of domains. */
const meant = Effect.fnUntraced(function* (filter: DomainSelection) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { customerId, endsBefore, extension, nameserver, orderId, registrar, renewal, search, status } = filter;
  const theirs = matching(search, searchable.customer(customers));
  return and(
    customerId === undefined ? undefined : eq(domains.customerId, customerId),
    orderId === undefined ? undefined : eq(domains.orderId, orderId),
    narrowed(registrar, (one) => eq(domains.registrar, one)),
    narrowed(extension, (one) => eq(domains.extension, one)),
    nameserver === undefined ? undefined : sql`${domains.nameservers} @> jsonb_build_array(${nameserver}::text)`,
    narrowed(renewal, (one) => eq(domains.autoRenew, one === "automatic")),
    narrowed(status, (one) => standing(one, today)),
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

/** What a filter asks of the names from elsewhere, that is of their services. */
const meantOutside = Effect.fnUntraced(function* (filter: DomainSelection) {
  const { read } = yield* Database;
  const { customerId, endsBefore, extension, nameserver, orderId, registrar, renewal, search, status } = filter;
  const theirs = matching(search, searchable.customer(customers));
  return and(
    Hosted.isExternal,
    // Of these nothing is known here, so none of them is what was asked for.
    Array.every([endsBefore, nameserver, orderId], Predicate.isUndefined) ? undefined : nothing,
    narrowed(registrar, () => nothing),
    narrowed(renewal, () => nothing),
    customerId === undefined ? undefined : eq(services.customerId, customerId),
    narrowed(extension, (one) => sql`substring(${services.domain} from position('.' in ${services.domain})) = ${one}`),
    narrowed(status, standingOutside),
    theirs === undefined
      ? undefined
      : or(
          matching(search, searchable.domain({ name: services.domain })),
          inArray(services.customerId, read.select({ id: customers.id }).from(customers).where(theirs)),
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

/** How many names match in each part of the list, and which extensions there are to choose from. */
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
      elsewhere: inPart("elsewhere"),
    })
    .from(domains)
    .where(yield* meant(filter));
  const there = yield* read
    .selectDistinct({ extension: domains.extension })
    .from(domains)
    .where(yield* meant(Struct.omit(filter, ["extension"])))
    .orderBy(asc(domains.extension));
  const outside = (part: DomainStanding) =>
    Effect.flatMap(meantOutside({ ...filter, status: part }), (condition) => read.$count(services, condition));
  const { active, all, differing, elsewhere, expiring, late } = found ?? {
    all: 0,
    active: 0,
    expiring: 0,
    late: 0,
    differing: 0,
    elsewhere: 0,
  };
  return {
    all: all + (yield* outside("external")),
    active,
    expiring,
    late,
    differing,
    elsewhere: elsewhere + (yield* outside("elsewhere")),
    extensions: Array.map(there, Struct.get("extension")),
  } satisfies DomainCounts;
});

/** What has no day comes after all others. */
const lastWithout = (day: SQLWrapper) => sql`coalesce(${dayNumber(day)}, 1e6)`;

/** The domains that match, in the order that staff ask for. */
export const list = Effect.fn("DomainList.list")(function* (filter: DomainsWanted) {
  const { read } = yield* Database;
  const sequence = ordered(DomainSequence, filter, domains.id, {
    added: null,
    name: domains.name,
    customer: customers.name,
    expiresOn: lastWithout(domains.expiresOn),
  });
  const found = yield* read
    .select({ id: domains.id, place: sequence.place })
    .from(domains)
    .innerJoin(customers, eq(customers.id, domains.customerId))
    .where(and(sequence.where, yield* meant(filter), changedOf(domains.id, filter)))
    .orderBy(...sequence.orderBy)
    .limit(oneMore(filter));
  const { entries, next } = sequence.partOf(found);
  const those = yield* Domains.staffThose(Array.map(entries, Struct.get("id")));
  return {
    entries: Array.flatMap(entries, ({ id }) => Array.filter(those, (domain) => domain.id === id)),
    next,
  };
});

/** Some domains with what somebody may have to do something about. */
const listed = Effect.fnUntraced(function* (ids: ReadonlyArray<DomainId>) {
  const { read } = yield* Database;
  const those = yield* Domains.staffThose(ids);
  const sights = yield* Hosted.sightsOf(ids);
  const differing = yield* read.query.domainFindings.findMany({
    where: { domainId: { in: [...ids] }, side: { isNull: true } },
    columns: { domainId: true },
  });
  return Array.map(those, (domain) =>
    ListedName.cases.Domain.make({
      ...domain,
      isDiffering: Array.some(differing, ({ domainId }) => domainId === domain.id),
      sight: pipe(
        Array.findFirst(sights, ({ id }) => id === domain.id),
        Option.map(Struct.get("sight")),
        Option.getOrNull,
      ),
    }),
  );
});

/** The domains that match and the names from elsewhere, in the order that staff ask for. */
export const names = Effect.fn("DomainList.names")(function* (filter: StaffDomainFilter) {
  const { read } = yield* Database;
  const from = sql`(
    select ${domains.id} as id, ${domains.id} as domain_id, null as service_id, ${domains.name} as name,
      ${domains.customerId} as customer_id, ${domains.expiresOn} as expires_on
    from ${domains} where ${(yield* meant(filter)) ?? sql`true`}
    union all
    select ${services.id}, null, ${services.id}, ${services.domain}, ${services.customerId}, null
    from ${services} where ${(yield* meantOutside(filter)) ?? sql`true`}
  ) as names`;
  const sequence = ordered(DomainSequence, filter, sql`names.id`, {
    added: null,
    name: sql`names.name`,
    customer: customers.name,
    expiresOn: lastWithout(sql`names.expires_on`),
  });
  const found = yield* read
    .select({
      id: sql<string>`names.id`,
      domainId: sql<DomainId | null>`names.domain_id`,
      serviceId: sql<ServiceId | null>`names.service_id`,
      place: sequence.place,
    })
    .from(from)
    .innerJoin(customers, eq(customers.id, sql`names.customer_id`))
    .where(sequence.where)
    .orderBy(...sequence.orderBy)
    .limit(oneMore(filter));
  const { entries, next } = sequence.partOf(found);
  const told: ReadonlyArray<ListedName> = [
    ...(yield* listed(Array.flatMap(entries, ({ domainId }) => Array.fromNullishOr(domainId)))),
    ...(yield* Hosted.externals(Array.flatMap(entries, ({ serviceId }) => Array.fromNullishOr(serviceId)))),
  ];
  return { entries: Array.flatMap(entries, ({ id }) => Array.filter(told, (name) => name.id === id)), next };
});
