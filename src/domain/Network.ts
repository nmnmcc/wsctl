/** Networks of the internet, from one address to all of them. */
import { Array, Option, pipe, Result, Schema, SchemaTransformation, String } from "effect";
import { IpInterface, IpNetwork, NetAddress } from "effect/net";

import { expects } from "./Problem.ts";

const networkOf = (text: string) =>
  pipe(
    IpInterface.fromString(text, { prefix: "optional" }),
    Result.flatMap(({ address, prefixLength }) => IpNetwork.fromAddress(address, prefixLength)),
  );

/** A network as people write it. One that is a single address needs no length. */
export const writtenAs = (network: IpNetwork.IpNetwork): string =>
  IpNetwork.addressCount(network) === 1n ? NetAddress.formatIp(network.address) : IpNetwork.format(network);

/** From what has been checked to be a network, and back. */
const written = SchemaTransformation.transform({
  decode: (text: string) => Result.getOrThrow(networkOf(text)),
  encode: writtenAs,
});

/** A network that is known already. Pages keep it in JSON as people write it. */
const Known = Schema.declare(IpNetwork.isIpNetwork, {
  expected: "IpNetwork",
  toCodecJson: () => Schema.link<IpNetwork.IpNetwork>()(Schema.String, written),
});

/** A network as people write it. An address alone is one that has nothing else in it. */
export const Network = Schema.String.check(
  Schema.makeFilter((text) => Result.isSuccess(networkOf(text)), expects("network")),
).pipe(Schema.decodeTo(Known, written));

/** The address of a visitor. A server that listens on both versions has IPv4 addresses within IPv6 ones. */
const addressOf = (ip: string) => Result.map(NetAddress.ipFromString(ip), (address) => NetAddress.toCanonical(address));

/** The address of a visitor in the one form in which it is written down and compared. */
export const visitorAt = (ip: string): Option.Option<string> =>
  Result.getSuccess(Result.map(addressOf(ip), NetAddress.formatIp));

/**
 * One address as people write it, kept in the one form in which addresses are written down and compared. What is none
 * stays as it is, and the check says so.
 */
export const IpAddress = Schema.String.pipe(
  Schema.decode(
    SchemaTransformation.transform({
      decode: (text: string) => Option.getOrElse(visitorAt(String.trim(text)), () => text),
      encode: (ip: string) => ip,
    }),
  ),
).check(Schema.makeFilter((text) => Result.isSuccess(NetAddress.ipFromString(text)), expects("ip_address")));

/** The place of an address among all others of its version. */
export const placeOf = (address: NetAddress.IpAddress): bigint =>
  Array.reduce<number, bigint>(
    NetAddress.isIpv4Address(address) ? NetAddress.ipv4ToOctets(address) : NetAddress.ipv6ToOctets(address),
    0n,
    (place, octet) => place * 256n + BigInt(octet),
  );

/** The address at a place, of the same version as another one. */
export const addressAt = (place: bigint, like: NetAddress.IpAddress): NetAddress.IpAddress => {
  const size = NetAddress.width(like) / 8;
  const octets = Uint8Array.from({ length: size }, (_, index) =>
    Number((place >> BigInt(8 * (size - 1 - index))) & 255n),
  );
  return NetAddress.isIpv4Address(like)
    ? NetAddress.ipv4FromBytesUnsafe(octets)
    : NetAddress.ipv6FromBytesUnsafe(octets);
};

/** Whether an address is in one of the networks. */
export const isWithin = (networks: ReadonlyArray<IpNetwork.IpNetwork>, ip: string): boolean =>
  Result.match(addressOf(ip), {
    onFailure: () => false,
    onSuccess: (address) => Array.some(networks, (network) => IpNetwork.contains(network, address)),
  });

/** The network in which an address is, by how much of it is the same for all of that network. */
const around = (ip: string, bits: { readonly v4: number; readonly v6: number }): Option.Option<IpNetwork.IpNetwork> =>
  Result.getSuccess(
    Result.flatMap(addressOf(ip), (address) =>
      IpNetwork.fromAddress(address, NetAddress.isIpv6Address(address) ? bits.v6 : bits.v4),
    ),
  );

/**
 * What counts as one visitor: an address or, as everyone has a whole network
 * of them in IPv6, the smallest network that providers give to a customer.
 */
export const networkOfVisitor = (ip: string) => around(ip, { v4: 32, v6: 64 });

/**
 * What one stranger can have at most without effort, where it matters that many are not the same one: all that a
 * provider gives to a customer in IPv6, and the neighbours of an address in IPv4.
 */
export const networkOfStranger = (ip: string) => around(ip, { v4: 24, v6: 48 });
