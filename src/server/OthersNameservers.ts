/**
 * Name servers below the domains of others. A registry knows one only once it
 * was told of it, which some registrars do by themselves with each name that a
 * domain is to be led to. It is the operator's there, so whoever has the domain
 * above it would have a name server that they never asked for and cannot get rid
 * of. Whose domain that is, only wsctl knows.
 */
import { Array, Effect, HashSet, Option, pipe, Predicate, Record } from "effect";

import { Refused } from "#domain/Errors";
import type { HostName } from "#domain/Text";

import * as Domains from "./Domains.ts";
import type { Registrar, Registration, Transfer } from "./modules/Registrar.ts";
import { inquiry } from "./Operation.ts";
import * as OwnNameservers from "./OwnNameservers.ts";

type Led = Pick<Domains.Domain, "customerId" | "registrar">;

/** The domains of others at the same registrar that some names are below, each with these. Those of the operator are for all. */
const belowOthers = Effect.fnUntraced(function* ({ customerId, registrar }: Led, nameservers: ReadonlyArray<HostName>) {
  const own = yield* OwnNameservers.all;
  const found = yield* Effect.forEach(
    Array.filter(nameservers, (host) => !HashSet.has(own, host)),
    (host) =>
      Effect.map(
        Domains.above(host),
        Option.map(({ name, ...whose }) => ({ ...whose, name, host })),
      ),
  );
  return pipe(
    Array.getSomes(found),
    Array.filter((one) => one.customerId !== customerId && one.registrar === registrar),
    Array.groupBy(({ name }) => name),
    Record.values,
  );
});

/** Refuses name servers below the domains of others that are not there yet, as far as the registrar tells of them. */
const verify = Effect.fn("OthersNameservers.verify")(function* (
  { hosts }: Registrar,
  domain: Led,
  nameservers: ReadonlyArray<HostName>,
) {
  if (Predicate.isUndefined(hosts)) return;
  yield* Effect.forEach(
    yield* inquiry(belowOthers(domain, nameservers)),
    Effect.fnUntraced(function* (wanted) {
      const present = yield* hosts.list(Array.headNonEmpty(wanted).name);
      if (present === null) return undefined;
      const lacking = Array.findFirst(wanted, ({ host }) => !Array.some(present, ({ name }) => name === host));
      return Option.isNone(lacking)
        ? undefined
        : yield* new Refused({ rule: "nameserver_unknown", detail: lacking.value.host });
    }),
    { discard: true },
  );
});

/** A registrar that leads a domain to no such name server. */
export const heeding = (registrar: Registrar, domain: Led) => ({
  ...registrar,
  register: (registration: Registration) =>
    Effect.andThen(verify(registrar, domain, registration.nameservers), registrar.register(registration)),
  transfer: (transfer: Transfer) =>
    Effect.andThen(verify(registrar, domain, transfer.nameservers), registrar.transfer(transfer)),
  setNameservers: (name: HostName, nameservers: ReadonlyArray<HostName>) =>
    Effect.andThen(verify(registrar, domain, nameservers), registrar.setNameservers(name, nameservers)),
});
