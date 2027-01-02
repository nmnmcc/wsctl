/**
 * Where wsctl goes when someone types in an address. Whoever may enter one,
 * such as that of a web hook, shall not learn with it what listens beside
 * wsctl or in its network, so such an address leads to the internet only.
 */
import { Array, Context, Effect, Layer, Result, String } from "effect";
import { Dns, IpNetwork, NetAddress } from "effect/net";

import type { Rule } from "#domain/Errors";

import * as Variables from "../Variables.ts";

/**
 * What IANA sets aside of IPv4 for one's own machine and network, or for no one.
 *
 * https://www.iana.org/assignments/iana-ipv4-special-registry
 */
const ownNetworks = Array.map(
  [
    "0.0.0.0/8",
    "10.0.0.0/8",
    "100.64.0.0/10",
    "127.0.0.0/8",
    "169.254.0.0/16",
    "172.16.0.0/12",
    "192.0.0.0/24",
    "192.88.99.0/24",
    "192.168.0.0/16",
    "198.18.0.0/15",
    "224.0.0.0/3",
  ],
  IpNetwork.fromStringUnsafe,
);

/**
 * What it sets aside for documentation, and for ways of tunnelling into other networks: of IPv4, and of the part of
 * IPv6 that is given out.
 *
 * https://www.iana.org/assignments/iana-ipv6-special-registry
 */
const setAside = Array.map(
  ["192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24", "2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"],
  IpNetwork.fromStringUnsafe,
);

/** Of IPv6, only these are given out at all. Everything else there leads nowhere on the internet. */
const givenOut = IpNetwork.fromStringUnsafe("2000::/3");

const isAmong = (networks: ReadonlyArray<IpNetwork.IpNetwork>, address: NetAddress.IpAddress): boolean =>
  Array.some(networks, (network) => IpNetwork.contains(network, address));

/**
 * Whether an address is one of a machine or of a network of its own, which only who is in it has to do with. Of IPv6,
 * only `2000::/3` is given out, so that `fc00::/7` and `fe80::/10` are such, too.
 */
export const isOfOwnNetwork = (address: string): boolean =>
  Result.match(NetAddress.ipFromString(address), {
    onFailure: () => true,
    onSuccess: (ip) => isAmong(ownNetworks, ip) || (!NetAddress.isIpv4Address(ip) && !IpNetwork.contains(givenOut, ip)),
  });

/** Whether an address is one on the internet. */
export const isPublic = (address: string): boolean =>
  !isOfOwnNetwork(address) &&
  Result.match(NetAddress.ipFromString(address), {
    onFailure: () => false,
    onSuccess: (ip) => !isAmong(setAside, ip),
  });

/** Whether a connection may be made to an address, with encryption or without. */
export type Admits = (address: string, isEncrypted: boolean) => boolean;

/** The address that a host is. One of IPv6 is in brackets where a URL has it, and this name never stands for another machine. */
const addressIn = (host: string): string =>
  /^(?:.*\.)?localhost$/i.test(host) ? "127.0.0.1" : String.replace(/^\[(.*)\]$/, "$1")(host);

const isAddress = (address: string): boolean => Result.isSuccess(NetAddress.ipFromString(address));

/** Why nothing goes to an address: it could if it was encrypted, or it is one of a network that nobody has opened. */
export type Hindrance = Extract<Rule, "address_not_encrypted" | "address_out_of_reach">;

/** What a rule says of an address of IP, if it does not admit it. */
export const hindranceAt = (admits: Admits, address: string, isEncrypted: boolean): Hindrance | null => {
  if (admits(address, isEncrypted)) return null;
  return !isEncrypted && admits(address, true) ? "address_not_encrypted" : "address_out_of_reach";
};

/**
 * The same of a host, if it is an address, which is known before anybody goes there. A name is looked at when it is looked up, as
 * it can stand for another address by then.
 */
export const hindranceOfHost = (admits: Admits, host: string, isEncrypted: boolean): Hindrance | null => {
  const address = addressIn(host);
  return isAddress(address) ? hindranceAt(admits, address, isEncrypted) : null;
};

/** The addresses for which a name stands now, or none if nobody knows. */
type LookUp = (host: string) => Effect.Effect<ReadonlyArray<string>>;

/** The networks besides the internet that such an address may lead to. */
export class Reach extends Context.Service<
  Reach,
  {
    /** Whether a connection may be made to an IP address. One without encryption never goes through the internet. */
    readonly admits: Admits;
    /**
     * Why nothing would ever go to what somebody enters, so that they learn it now, and not once something is lost. What a name
     * stands for is looked at again each time, so only one without encryption is looked up here, as few of those are right.
     */
    readonly hindranceOf: (address: URL) => Effect.Effect<Hindrance | null>;
  }
>()("wsctl/server/security/Reach") {
  static readonly within = (
    networks: ReadonlyArray<IpNetwork.IpNetwork>,
    lookUp: LookUp = () => Effect.succeed([]),
  ) => {
    const admits: Admits = (address, isEncrypted) =>
      Result.match(NetAddress.ipFromString(address), {
        onFailure: () => false,
        onSuccess: (ip) => isAmong(networks, ip) || (isEncrypted && isPublic(address)),
      });
    return Reach.of({
      admits,
      hindranceOf: Effect.fnUntraced(function* ({ hostname, protocol }: URL) {
        const isEncrypted = protocol === "https:";
        const isName = !isAddress(addressIn(hostname));
        if (!isName || isEncrypted) return hindranceOfHost(admits, hostname, isEncrypted);
        const found = Array.map(yield* lookUp(hostname), (address) => hindranceAt(admits, address, isEncrypted));
        // Whatever a name stands for that nobody knows yet, it is on the internet or in a network that was opened.
        const unknown = Array.isReadonlyArrayEmpty(networks) ? "address_not_encrypted" : null;
        return Array.contains(found, null) ? null : (found[0] ?? unknown);
      }),
    });
  };

  /**
   * `WSCTL_REACHABLE_NETWORKS` lists networks of the operator that hooks and
   * plugins may go to as well, such as `10.0.5.0/24`. Only whoever runs wsctl
   * can say so, and not those who may edit hooks or write plugins.
   */
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const dns = yield* Dns.Dns;
      return Reach.within(yield* Variables.reachableNetworks.config, (host) =>
        dns.lookup(host).pipe(
          Effect.timeout("2 seconds"),
          Effect.map(Array.map(NetAddress.formatIp)),
          Effect.orElseSucceed(() => []),
        ),
      );
    }),
  );
}
