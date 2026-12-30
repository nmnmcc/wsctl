/** The services of all customers, as staff look for them: where each of them is, and what comes of it next. */
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { Array, Effect, HashMap, HashSet, Option, Order } from "effect";

import { isAllBut } from "#domain/AllBut";
import * as CalendarDate from "#domain/CalendarDate";
import type { ServiceId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import type {
  ServiceCounts,
  ServiceCountsFilter,
  ServiceState,
  StaffServiceEntry,
  StaffServiceFilter,
  ServicesWanted,
} from "#domain/Services";
import { isLiveService, isRunningService, LiveServiceStatus } from "#domain/Vocabulary";

import * as Ahead from "./Ahead.ts";
import { Database } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, matching, searchable } from "./database/Search.ts";
import { isUnmade } from "./Failures.ts";
import { type ServiceCondition, suspendedAfter, unpaidFor } from "./LateServices.ts";
import { Office } from "./Operation.ts";
import { ofPayer, payerFrom } from "./Reference.ts";
import * as Services from "./Services.ts";
import { changedOf } from "./Since.ts";
import * as Taxes from "./Taxes.ts";

const { customers } = tables;

/** What is true of the services in a state. */
const inState = (state: ServiceState, { settings, today }: Office["Service"]): ServiceCondition => {
  const { suspendAfter, terminateAfter } = settings;
  if (state === "failed") return { status: "pending", RAW: ({ id }) => isUnmade(id) };
  if (state === "pending") return { status: "pending", RAW: ({ id }) => sql`not ${isUnmade(id)}` };
  if (state === "suspending")
    return suspendAfter === null ? { RAW: sql`false` } : suspendedAfter(1, today, null, settings);
  if (state === "ending")
    return {
      status: { in: [...LiveServiceStatus.literals] },
      OR: [
        { endsOn: { isNotNull: true } },
        { cancelRequests: { done: false } },
        ...(terminateAfter === null
          ? []
          : [
              {
                status: "suspended",
                RAW: ({ suspension }: Pick<typeof tables.services, "suspension">) =>
                  sql`${suspension} ->> '_tag' = 'Overdue'`,
                ...unpaidFor(1, today),
              } as const,
            ]),
      ],
    };
  return { status: state };
};

type ServiceSelection = Omit<StaffServiceFilter, "before">;

/** What a filter asks of services. */
const meant = Effect.fnUntraced(function* (filter: ServiceSelection) {
  const { read } = yield* Database;
  const office = yield* Office;
  const { customerId, cycle, orderId, productId, search, serverId, status } = filter;
  const theirs = matching(search, searchable.customer(customers));
  const being = (state: ServiceState) =>
    read.query.services.findMany({ where: inState(state, office), columns: { id: true } });
  const condition: ServiceCondition = {
    customerId: given(customerId),
    orderId: given(orderId),
    RAW: (service) =>
      given(
        and(
          narrowed(cycle, (one) => eq(service.cycle, one)),
          narrowed(productId, (one) => eq(service.productId, one)),
          narrowed(serverId, (one) => eq(service.serverId, one)),
          isAllBut(status) ? sql`${service.id} not in (${being(status.allBut)})` : undefined,
          theirs === undefined
            ? undefined
            : or(
                matching(search, searchable.service(service)),
                sql`${service.customerId} in ${read.select({ id: customers.id }).from(customers).where(theirs)}`,
              ),
        ),
      ),
    AND: given(status === undefined || isAllBut(status) ? undefined : [inState(status, office)]),
  };
  return condition;
});

/** The IDs of the services that match, for a query about something else of them. */
export const thoseThatMatch = Effect.fn("ServiceList.thoseThatMatch")(function* (filter: ServiceSelection) {
  const { read } = yield* Database;
  return read.query.services.findMany({ where: yield* meant(filter), columns: { id: true } });
});

/** The same as they are, those of the latest first. */
export const idsOf = Effect.fn("ServiceList.idsOf")(function* (filter: ServiceSelection, most: number) {
  const { read } = yield* Database;
  return yield* read.query.services.findMany({
    where: yield* meant(filter),
    columns: { id: true },
    orderBy: { id: "desc" },
    limit: most,
  });
});

/** How many services match in each part of the list. */
export const counts = Effect.fn("ServiceList.counts")(function* (filter: ServiceCountsFilter) {
  const { read } = yield* Database;
  const inPart = (part: Pick<ServiceSelection, "status">) =>
    Effect.flatMap(thoseThatMatch({ ...filter, ...part }), (found) => read.$count(sql`(${found}) as found`));
  return yield* Effect.all(
    {
      all: inPart({}),
      pending: inPart({ status: "pending" }),
      failed: inPart({ status: "failed" }),
      suspending: inPart({ status: "suspending" }),
      suspended: inPart({ status: "suspended" }),
      ending: inPart({ status: "ending" }),
    } satisfies Record<keyof ServiceCounts, unknown>,
    { concurrency: 3 },
  );
});

const select = Effect.fnUntraced(function* (where: ServiceCondition, limit: number) {
  const { read } = yield* Database;
  return yield* read.query.services.findMany({
    where,
    columns: { ...Services.ofEntry.columns, username: true, gateway: true, spareUntil: true },
    with: {
      ...Services.ofEntry.with,
      customer: ofPayer,
      server: { columns: { id: true, name: true } },
      cancelRequests: { where: { done: false }, columns: { endsOn: true } },
    },
    orderBy: { id: "desc" },
    limit,
  });
});
type Found = Effect.Success<ReturnType<typeof select>>[number];

/** Which of some services their panels could not set up. */
const unmadeAmong = Effect.fnUntraced(function* (ids: ReadonlyArray<ServiceId>) {
  const { read } = yield* Database;
  const { services } = tables;
  const found = yield* read
    .select({ id: services.id })
    .from(services)
    .where(and(inArray(services.id, ids), isUnmade(services.id)));
  return HashSet.fromIterable(Array.map(found, ({ id }) => id));
});

/** What the list tells of services. */
const entriesOf = Effect.fnUntraced(function* (entries: ReadonlyArray<Found>) {
  const { settings, today } = yield* Office;
  const taxation = yield* Taxes.now;
  const failed = yield* unmadeAmong(Array.flatMap(entries, ({ id, status }) => (status === "pending" ? [id] : [])));
  const stops = yield* Ahead.stopsOf(
    Array.dedupe(Array.flatMap(entries, ({ customer, status }) => (isLiveService(status) ? [customer.id] : []))),
  );
  // What is only due is not late yet, and so nothing is suspended for it so far.
  const isLate = ({ since }: Ahead.Stop) => since < today;
  const late = Ahead.earliest(Array.filter(stops.late, ({ on }) => on < today));
  const suspended = Ahead.earliest(Array.filter(stops.suspensions, isLate));
  const terminated = Ahead.earliest(Array.filter(stops.terminations, isLate));

  const stopOf = (service: Found) => {
    const { cancelRequests, endsOn, id, status } = service;
    if (!isLiveService(status)) return null;
    const days = [
      ...Option.toArray(HashMap.get(isRunningService(status) ? suspended : terminated, id)),
      ...(endsOn === null ? [] : [endsOn]),
      ...Array.map(cancelRequests, ({ endsOn: day }) => CalendarDate.max(day, today)),
    ];
    return Array.isReadonlyArrayNonEmpty(days) ? Array.min(days, Order.String) : null;
  };

  return Array.map(entries, (service): StaffServiceEntry => {
    const { customer: payer, gateway, id, server, spareUntil, status, username } = service;
    const { customer, ...paying } = payerFrom(payer, taxation);
    return {
      ...Services.entryOf(service, paying, settings),
      customer,
      server,
      username,
      gateway,
      spareUntil,
      hasFailed: HashSet.has(failed, id),
      overdueSince: isLiveService(status) ? Option.getOrNull(HashMap.get(late, id)) : null,
      stopsOn: stopOf(service),
    };
  });
});

/** The services that match, the newest first. */
export const list = Effect.fn("ServiceList.list")(function* ({ before, ...filter }: ServicesWanted) {
  const isNews: ServiceCondition = { RAW: (service) => given(changedOf(service.id, filter)) };
  const found = yield* select({ AND: [yield* meant(filter), isNews], id: after(before) }, oneMore(filter));
  const { entries, next } = pageOf(found, filter);
  return { entries: yield* entriesOf(entries), next };
});

/** Some services. */
export const those = Effect.fn("ServiceList.those")(function* (ids: ReadonlyArray<ServiceId>) {
  return Array.isReadonlyArrayEmpty(ids) ? [] : yield* entriesOf(yield* select({ id: { in: [...ids] } }, ids.length));
});
