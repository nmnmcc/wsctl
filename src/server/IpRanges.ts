/**
 * The IP addresses that the operator gives to services. A service gets a free one of a range that is for its server, and
 * gives it back when nothing of it is there any more. Who had an address and when stays known, as whoever complains about
 * what came from it may do so much later.
 */
import { and, eq, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { Array, Effect, Option, Result, Struct } from "effect";
import { IpNetwork, NetAddress } from "effect/net";

import type { IpAssignmentId, IpRangeId, ServerId, ServiceId } from "#domain/Ids";
import {
  endsOf,
  type IpAssignmentFilter,
  type IpAssignmentInput,
  type IpAssignmentView,
  type IpRangeInput,
  type IpRangeView,
  sizeOf,
} from "#domain/IpRanges";
import { oneMore, type Page, pageOf } from "#domain/Page";
import { OpenServiceStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import type { AddressCount, GivenAddress } from "./modules/Panel.ts";
import { asked, audit, first, known, Office } from "./Operation.ts";
import { ofCustomer, ofService, serviceName } from "./Reference.ts";
import { isOfOwnNetwork } from "./security/Reach.ts";

const { ipAssignments, ipRanges, ipRangeServers, services } = tables;

type Range = typeof ipRanges.$inferSelect;

const { formatIp } = NetAddress;

/** An address that a service has now. */
interface HeldAddress extends GivenAddress {
  readonly id: IpAssignmentId;
}

/** What a range says, with its addresses as they are written. */
const written = ({ first: from, gateway, kept, last, name, network }: Range) => ({
  name,
  network,
  gateway: formatIp(gateway),
  first: from === null ? null : formatIp(from),
  last: last === null ? null : formatIp(last),
  kept,
});

const isHeld = isNull(ipAssignments.returnedAt);

const views = Effect.fnUntraced(function* (where: { readonly id?: IpRangeId }) {
  const { read } = yield* Database;
  const found = yield* read.query.ipRanges.findMany({
    where,
    with: { servers: { columns: { serverId: true }, orderBy: { serverId: "asc" } } },
    extras: { given: ({ id }) => read.$count(ipAssignments, and(eq(ipAssignments.rangeId, id), isHeld)) },
    orderBy: { name: "asc", id: "asc" },
  });
  return Array.map(found, ({ given, servers, ...range }): IpRangeView => {
    const all = written(range);
    return { ...all, id: range.id, servers: Array.map(servers, Struct.get("serverId")), given, size: sizeOf(all) };
  });
});

export const list = views({}).pipe(Effect.withSpan("IpRanges.list"));

export const view = Effect.fn("IpRanges.view")(function* (id: IpRangeId) {
  return yield* asked(Effect.map(views({ id }), ([range]) => range));
});

const addressOf = (ip: string): NetAddress.IpAddress => Result.getOrThrow(NetAddress.ipFromString(ip));

/** What is stored of what was entered. */
const valuesOf = ({ first: from, gateway, last, servers: _servers, ...range }: IpRangeInput) => ({
  ...range,
  ...endsOf({ network: range.network, first: from, last }),
  gateway: addressOf(gateway),
  first: from === null ? null : addressOf(from),
  last: last === null ? null : addressOf(last),
});

const isFor = Effect.fnUntraced(function* (rangeId: IpRangeId, servers: ReadonlyArray<ServerId>) {
  const writer = yield* Writer;
  yield* writer.delete(ipRangeServers).where(eq(ipRangeServers.rangeId, rangeId));
  if (Array.isReadonlyArrayNonEmpty(servers)) {
    yield* writer.insert(ipRangeServers).values(Array.map(servers, (serverId) => ({ rangeId, serverId })));
  }
});

export const add = Effect.fn("IpRanges.add")(function* (input: IpRangeInput) {
  const writer = yield* Writer;
  const { id } = yield* known(first(writer.insert(ipRanges).values(valuesOf(input)).returning({ id: ipRanges.id })));
  yield* isFor(id, input.servers);
  yield* audit({ _tag: "RecordSaved", record: "ipRange", name: input.name });
  return id;
});

/** Takes a range for whoever changes it or what it gives, so that nobody else does so meanwhile. */
const taken = Effect.fnUntraced(function* (where: SQL | undefined) {
  const writer = yield* Writer;
  return yield* writer.select().from(ipRanges).where(where).orderBy(ipRanges.id).for("update");
});

const heldOf = Effect.fnUntraced(function* (where: SQL) {
  const { read } = yield* Database;
  return yield* read.select().from(ipAssignments).where(and(where, isHeld)).orderBy(ipAssignments.id);
});

/** Changes a range. Machines are told the gateway and the length of the network, so those that have an address stay in it. */
export const edit = Effect.fn("IpRanges.edit")(function* (id: IpRangeId, input: IpRangeInput) {
  const writer = yield* Writer;
  yield* asked(Effect.map(taken(eq(ipRanges.id, id)), ([range]) => range));
  const held = yield* heldOf(eq(ipAssignments.rangeId, id));
  if (!Array.every(held, ({ ip }) => IpNetwork.contains(input.network, ip))) return yield* refuse("in_use");
  yield* writer.update(ipRanges).set(valuesOf(input)).where(eq(ipRanges.id, id));
  yield* isFor(id, input.servers);
  return yield* audit({ _tag: "RecordSaved", record: "ipRange", name: input.name });
});

/** Deletes a range of which no service has an address. */
export const remove = Effect.fn("IpRanges.remove")(function* (id: IpRangeId) {
  const writer = yield* Writer;
  const { name } = yield* asked(Effect.map(taken(eq(ipRanges.id, id)), ([range]) => range));
  if (Array.isReadonlyArrayNonEmpty(yield* heldOf(eq(ipAssignments.rangeId, id)))) return yield* refuse("in_use");
  yield* writer.delete(ipRanges).where(eq(ipRanges.id, id));
  return yield* audit({ _tag: "RecordDeleted", record: "ipRange", name });
});

/** Which service has an address or had it, the latest first. */
export const assignments = Effect.fn("IpRanges.assignments")(function* ({
  before,
  ip,
  rangeId,
  serviceId,
  ...part
}: IpAssignmentFilter) {
  const { read } = yield* Database;
  const found = yield* read.query.ipAssignments.findMany({
    where: {
      ...(rangeId === undefined ? {} : { rangeId }),
      ...(serviceId === undefined ? {} : { serviceId }),
      ...(ip === undefined ? {} : { ip: { eq: addressOf(ip) } }),
      ...(before === undefined ? {} : { id: { lt: before } }),
    },
    columns: { rangeId: false, serviceId: false },
    with: {
      range: { columns: { id: true, name: true } },
      service: { ...ofService, with: { ...ofService.with, customer: ofCustomer } },
    },
    orderBy: { id: "desc" },
    limit: oneMore(part),
  });
  return pageOf(
    Array.map(found, ({ service, ...assignment }): IpAssignmentView => ({
      ...assignment,
      ip: formatIp(assignment.ip),
      service: serviceName(service),
      customer: service.customer,
    })),
    part,
  ) satisfies Page<IpAssignmentView>;
});

/**
 * The address of a range that is given out next: the lowest that no service ever had or, if each was given before, the one
 * that came back first, so that nobody gets what somebody else had yesterday. What staff have written down as the address of
 * a service that is still there is not free either.
 */
const nextOf = Effect.fnUntraced(function* (range: Range) {
  const { read } = yield* Database;
  const from = sql`${formatIp(range.lowest)}::inet`;
  const to = sql`${formatIp(range.highest)}::inet`;
  const spared = sql.join(
    Array.map([...range.kept, formatIp(range.gateway)], (ip) => sql`(${ip}::inet)`),
    sql`, `,
  );
  const open = sql.join(
    Array.map(OpenServiceStatus.literals, (status) => sql`${status}`),
    sql`, `,
  );
  const [found] = yield* read.select({ ip: sql`next.ip`.mapWith(ipAssignments.ip) }).from(
    sql`(
        with known as (
          select ${ipAssignments.ip} as ip, ${ipAssignments.returnedAt} is null as is_taken, ${ipAssignments.returnedAt} as at
          from ${ipAssignments} where ${ipAssignments.ip} between ${from} and ${to}
          union all select spared.ip, true, null from (values ${spared}) as spared(ip)
          union all select ${services.ip}::inet, true, null from ${services}
          where pg_input_is_valid(${services.ip}, 'inet') and ${services.status} in (${open})
        ), free as (
          select ${from} as ip union select ip + 1 from known where ip >= ${from} and ip < ${to}
        )
        select coalesce(
          (select min(ip) from free where ip not in (select ip from known)),
          (select ip from known group by ip having not bool_or(is_taken) order by max(at), ip limit 1)
        ) as ip
      ) as next`,
  );
  return Option.fromNullishOr(found?.ip);
});

/**
 * Has the record of a service show an address that it has, IPv4 before IPv6. What staff have written there stays, and
 * customers learn nothing of the network of the operator.
 */
const show = Effect.fnUntraced(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const held = Array.map(yield* heldOf(eq(ipAssignments.serviceId, serviceId)), Struct.get("ip"));
  const [ipv4, ipv6] = [Array.filter(held, NetAddress.isIpv4Address), Array.filter(held, NetAddress.isIpv6Address)];
  const shown = Array.findFirst(Array.map([...ipv4, ...ipv6], formatIp), (ip) => !isOfOwnNetwork(ip));
  const former = read
    .select({ ip: sql`host(${ipAssignments.ip})` })
    .from(ipAssignments)
    .where(and(eq(ipAssignments.serviceId, serviceId), isNotNull(ipAssignments.returnedAt)));
  yield* writer
    .update(services)
    .set({ ip: Option.getOrElse(shown, () => "") })
    .where(and(eq(services.id, serviceId), or(eq(services.ip, ""), inArray(services.ip, former))));
});

const hand = Effect.fnUntraced(function* (serviceId: ServiceId, rangeId: IpRangeId, ip: NetAddress.IpAddress) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  yield* writer.insert(ipAssignments).values({ rangeId, serviceId, ip, givenAt: now });
});

/** Takes the next address of the first range that has one. */
const handNext = Effect.fnUntraced(function* (serviceId: ServiceId, ranges: ReadonlyArray<Range>) {
  for (const range of ranges) {
    const next = yield* nextOf(range);
    if (Option.isSome(next)) return yield* hand(serviceId, range.id, next.value);
  }
  return yield* refuse("no_free_ip_address");
});

/** Gives a service so many more addresses of a version, of the ranges for its server in the order in which they were added. */
const handMore = Effect.fnUntraced(function* (
  serviceId: ServiceId,
  serverId: ServerId,
  family: NetAddress.IpFamily,
  missing: number,
) {
  if (missing <= 0) return;
  const { read } = yield* Database;
  const here = read
    .select({ id: ipRangeServers.rangeId })
    .from(ipRangeServers)
    .where(eq(ipRangeServers.serverId, serverId));
  const ranges = Array.filter(
    yield* taken(inArray(ipRanges.id, here)),
    ({ gateway }) => NetAddress.familyOf(gateway) === family,
  );
  yield* Effect.replicateEffect(handNext(serviceId, ranges), missing, { discard: true });
});

const returned = Effect.fnUntraced(function* (where: SQL) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  return yield* writer.update(ipAssignments).set({ returnedAt: now }).where(and(where, isHeld)).returning();
});

/** Takes addresses back that a service does not use any more. */
export const takeBack = Effect.fn("IpRanges.takeBack")(function* (
  serviceId: ServiceId,
  ids: ReadonlyArray<IpAssignmentId>,
) {
  if (Array.isReadonlyArrayEmpty(ids)) return;
  yield* returned(inArray(ipAssignments.id, [...ids]));
  yield* show(serviceId);
});

/** Takes back all that a service has, of which nothing is at its server any more. Its record shows what it had. */
export const release = Effect.fn("IpRanges.release")(function* (serviceId: ServiceId) {
  yield* returned(eq(ipAssignments.serviceId, serviceId));
});

/** The addresses that a service has, in the order in which it got them, as its machine has to be told them. */
export const of = Effect.fn("IpRanges.of")(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  const found = yield* read
    .select({ id: ipAssignments.id, ip: ipAssignments.ip, network: ipRanges.network, gateway: ipRanges.gateway })
    .from(ipAssignments)
    .innerJoin(ipRanges, eq(ipRanges.id, ipAssignments.rangeId))
    .where(and(eq(ipAssignments.serviceId, serviceId), isHeld))
    .orderBy(ipAssignments.id);
  return Array.map(found, ({ gateway, id, ip, network }): HeldAddress => ({
    id,
    ip: formatIp(ip),
    family: NetAddress.familyOf(ip),
    prefixLength: network.prefixLength,
    gateway: formatIp(gateway),
  }));
});

const ofFamily = (all: ReadonlyArray<HeldAddress>, family: NetAddress.IpFamily) =>
  Array.filter(all, (address) => address.family === family);

/**
 * Sees to it that a service has at least as many addresses of each version as its machine is to have. Answers with those
 * that the machine is to have, and with those that come back once it does without them, which are the latest. Of a version
 * that is not counted, it keeps what it has.
 */
export const supply = Effect.fn("IpRanges.supply")(function* (
  serviceId: ServiceId,
  serverId: ServerId,
  { ipv4, ipv6 }: AddressCount,
) {
  const counted = [
    ["IPv4", ipv4],
    ["IPv6", ipv6],
  ] as const;
  const before = yield* of(serviceId);
  yield* Effect.forEach(
    counted,
    ([family, most]) => handMore(serviceId, serverId, family, (most ?? 0) - ofFamily(before, family).length),
    { discard: true },
  );
  yield* show(serviceId);
  const held = yield* of(serviceId);
  const surplus = Array.flatMap(counted, ([family, most]) =>
    most === null ? [] : Array.drop(ofFamily(held, family), most),
  );
  return { addresses: Array.difference(held, surplus), surplus: Array.map(surplus, Struct.get("id")) };
});

/** Gives a service an address that staff name, or the next one of a range. Its machine is not told of it. */
export const give = Effect.fn("IpRanges.give")(function* (serviceId: ServiceId, { ip, rangeId }: IpAssignmentInput) {
  const range = yield* asked(Effect.map(taken(eq(ipRanges.id, rangeId)), ([found]) => found));
  if (ip === null) {
    yield* handNext(serviceId, [range]);
  } else {
    const address = addressOf(ip);
    if (!IpNetwork.contains(range.network, address)) return yield* refuse("ip_address_not_in_range");
    yield* hand(serviceId, rangeId, address);
  }
  return yield* show(serviceId);
});
