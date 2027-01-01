/** Ranges of IP addresses of the operator, and which service has or had which address. */
import { Array, pipe, Result, Schema } from "effect";
import { IpNetwork, NetAddress } from "effect/net";

import { IpAssignmentId, IpRangeId, ServerId, ServiceId } from "./Ids.ts";
import { addressAt, IpAddress, Network, placeOf } from "./Network.ts";
import { inParts } from "./Page.ts";
import { fitting } from "./Problem.ts";
import { CustomerName, ServiceName } from "./Reference.ts";
import { Line } from "./Text.ts";

const range = {
  /** What staff call it. */
  name: Line,
  /** The network in which the machines are, whose length they are told with their address. */
  network: Network,
  /** Where machines send what goes elsewhere. It may be outside of the network, as some data centres have it. */
  gateway: IpAddress,
  /** The first address that is given out. Nothing for the first one that a machine can have. */
  first: Schema.NullOr(IpAddress),
  /** The last address that is given out. Nothing for the last one that a machine can have. */
  last: Schema.NullOr(IpAddress),
  /** Addresses between them that no service gets by itself, as something else has them. */
  kept: Schema.UniqueArray(IpAddress).check(Schema.isMaxLength(1000)),
  /** The servers whose machines get their addresses here. */
  servers: Schema.UniqueArray(ServerId),
};

interface Span {
  readonly network: IpNetwork.IpNetwork;
  readonly first: string | null;
  readonly last: string | null;
}

/** The address that a text is. All texts here have been checked to be one. */
const read = (ip: string): NetAddress.IpAddress => Result.getOrThrow(NetAddress.ipFromString(ip));

/**
 * The places of the first and the last address that are given out. A network of IPv4 keeps its first address, which is its
 * name, and its last, by which all of it is meant, and one of IPv6 its first, which is that of its routers. Networks of one
 * or two addresses have none to spare.
 */
const placesOf = ({ first, last, network }: Span): { readonly lowest: bigint; readonly highest: bigint } => {
  const isSmall = IpNetwork.addressCount(network) <= 2n;
  const from = placeOf(IpNetwork.firstAddress(network));
  const to = placeOf(IpNetwork.lastAddress(network));
  return {
    lowest: first === null ? (isSmall ? from : from + 1n) : placeOf(read(first)),
    highest: last === null ? (isSmall || IpNetwork.isIpv6Network(network) ? to : to - 1n) : placeOf(read(last)),
  };
};

/** The first and the last address that are given out. */
export const endsOf = (
  span: Span,
): { readonly lowest: NetAddress.IpAddress; readonly highest: NetAddress.IpAddress } => {
  const { highest, lowest } = placesOf(span);
  const like = span.network.address;
  return { lowest: addressAt(lowest, like), highest: addressAt(highest, like) };
};

/** How many addresses a range has to give, or nothing if they are so many that nobody counts them. */
export const sizeOf = ({
  gateway,
  kept,
  ...span
}: Span & { readonly gateway: string; readonly kept: ReadonlyArray<string> }) => {
  const { highest, lowest } = placesOf(span);
  const spared = pipe(
    Array.dedupe([...kept, gateway]),
    Array.map((ip) => read(ip)),
    Array.filter((address) => IpNetwork.contains(span.network, address)),
    Array.filter((address) => placeOf(address) >= lowest && placeOf(address) <= highest),
  ).length;
  const size = highest - lowest + 1n;
  return size > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(size) - spared;
};

const isIn = ({ network }: Pick<Span, "network">, ip: string | null): boolean =>
  ip === null || IpNetwork.contains(network, read(ip));

/** A range of addresses as staff enter it. */
export const IpRangeInput = Schema.Struct(range).check(
  fitting(
    "gateway",
    "ip_of_version",
    ({ gateway, network }) => NetAddress.familyOf(read(gateway)) === NetAddress.familyOf(network.address),
  ),
  fitting("first", "ip_in_network", (input) => isIn(input, input.first)),
  fitting("last", "ip_in_network", (input) => isIn(input, input.last)),
  fitting("last", "ip_not_before_first", (input) => {
    if (!isIn(input, input.first) || !isIn(input, input.last)) return true;
    const { highest, lowest } = placesOf(input);
    return lowest <= highest;
  }),
  fitting("kept", "ip_in_network", (input) => Array.every(input.kept, (ip) => isIn(input, ip))),
);
export type IpRangeInput = typeof IpRangeInput.Type;

export const IpRangeView = Schema.Struct({
  ...range,
  id: IpRangeId,
  /** How many of its addresses services have now. */
  given: Schema.Int,
  /** How many addresses it has to give in all, or nothing if they are so many that nobody counts them. */
  size: Schema.NullOr(Schema.Int),
});
export type IpRangeView = typeof IpRangeView.Type;

/** Which addresses are looked for, those that services have now and those that they had. */
export const IpAssignmentFilter = Schema.Struct({
  ...inParts(IpAssignmentId),
  /** Only addresses of this range. */
  rangeId: Schema.optionalKey(IpRangeId),
  /** Only this address. */
  ip: Schema.optionalKey(IpAddress),
  /** Only what this service has or had. */
  serviceId: Schema.optionalKey(ServiceId),
});
export type IpAssignmentFilter = typeof IpAssignmentFilter.Type;

/** An IP address with the service that has or had it. */
export const IpAssignmentView = Schema.Struct({
  id: IpAssignmentId,
  ip: Schema.String,
  /** The range that it is of. Nothing if that was deleted since. */
  range: Schema.NullOr(Schema.Struct({ id: IpRangeId, name: Schema.String })),
  service: ServiceName,
  customer: CustomerName,
  givenAt: Schema.DateTimeUtc,
  /** Since when the service has it no more. Nothing as long as it does. */
  returnedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type IpAssignmentView = typeof IpAssignmentView.Type;

/** An address for a service: a free one of a range, or the one that staff name. */
export const IpAssignmentInput = Schema.Struct({
  rangeId: IpRangeId,
  /** An address of the network of the range, which may also be one that no service gets by itself. */
  ip: Schema.NullOr(IpAddress),
});
export type IpAssignmentInput = typeof IpAssignmentInput.Type;
