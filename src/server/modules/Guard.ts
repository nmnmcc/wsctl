/**
 * Connections to addresses that someone else chose: the destinations of
 * hooks, the servers of registries, the websites of hosted domains. Each goes
 * only where its rule admits, and the rule sees the very address that is
 * connected to, whether it was written out, looked up, or reached by a
 * redirect, since a name may stand for another address by then.
 */
import { lookup, type LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";

import Undici, { type buildConnector } from "@effect/platform-node/Undici";
import { Array, Data, Option } from "effect";

import { type Admits, isBarred } from "../security/Reach.ts";

/** Why there is no connection. */
export const barring = "the address is not one on the internet, and WSCTL_REACHABLE_NETWORKS does not name it";

/** The same, in the place where Node.js has its codes. */
class Barred extends Data.TaggedError("Barred") {
  readonly code = barring;
}

/** Looks up a name as usual, and keeps the addresses that the rule admits. */
export const lookingUp =
  (admits: Admits, isEncrypted: boolean): LookupFunction =>
  (hostname, options, callback) => {
    lookup(hostname, { ...options, all: true }, (error, found: ReadonlyArray<LookupAddress>) => {
      const admitted = Array.filter(found ?? [], ({ address }) => admits(address, isEncrypted));
      Option.match(Array.head(admitted), {
        onNone: () => {
          callback(error ?? new Barred(), [], 0);
        },
        onSome: ({ address, family }) => {
          if (options.all === true) callback(null, admitted);
          else callback(null, address, family);
        },
      });
    });
  };

/**
 * How undici connects: only where the rule admits, also when a client follows
 * a redirect, and otherwise as the options say, such as whether the
 * certificate has to be valid.
 */
export const connector = (admits: Admits, built: buildConnector.BuildOptions = {}): buildConnector.connector => {
  const connectors = {
    open: Undici.buildConnector({ ...built, lookup: lookingUp(admits, false) }),
    encrypted: Undici.buildConnector({ ...built, lookup: lookingUp(admits, true) }),
  };
  return (options, callback) => {
    const isEncrypted = options.protocol === "https:";
    if (isBarred(admits, options.hostname, isEncrypted)) callback(new Barred(), null);
    else connectors[isEncrypted ? "encrypted" : "open"](options, callback);
  };
};
