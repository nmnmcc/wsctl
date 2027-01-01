/** What a registry tells of a domain (RFC 5731), with what the extensions add to it. */
import { Domain, Failure, Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Redacted, Result, Schema, String } from "effect";
import { NetAddress } from "effect/net";

import { childrenOf, type Element, element, having, rooted, textIn, textOf, textsIn, within } from "./Elements.ts";
import { type Answer, done, isDone, type Session, transferring } from "./Session.ts";

type HostName = Registrar.HostName;

/** An address in the one form in which it is compared, as those of the sixth version can be written in many. */
const inShort = (address: string): string =>
  Result.match(NetAddress.ipFromString(address), { onFailure: () => address, onSuccess: NetAddress.formatIp });

const Address = Schema.Union([Registrar.Ipv4, Registrar.Ipv6]);
type Address = typeof Address.Type;

const Checked = Schema.Struct({ name: Registrar.HostName, avail: Schema.Literals(["0", "1", "false", "true"]) });

/** Which names are free, as the answer to a question about domains or name servers says. */
export const checkedIn = Effect.fnUntraced(function* ({ data }: Answer, prefix: "domain" | "host") {
  const checks = Option.flatMap(data, (one) => within(one, prefix, "chkData"));
  if (Option.isNone(checks)) return yield* Failure.undocumented;
  return yield* Effect.forEach(childrenOf(checks.value, prefix, "cd"), (check) =>
    Effect.fromOption(within(check, prefix, "name")).pipe(
      Effect.flatMap((name) =>
        Schema.decodeUnknownEffect(Checked)({ name: textOf(name), avail: name.attributes["avail"] }),
      ),
      Effect.map(({ avail, name }) => ({ name, isAvailable: avail === "1" || avail === "true" })),
      Effect.catch(() => Failure.undocumented),
    ),
  );
});

/** Those of some name servers of which the registry does not know yet. */
export const missingAmong = Effect.fnUntraced(function* ({ ask }: Session, names: ReadonlyArray<HostName>) {
  const answer = yield* Effect.flatMap(
    ask(element("check", rooted("host", "check", ...Array.map(names, (name) => element("host:name", name))))),
    done,
  );
  return Array.map(
    Array.filter(yield* checkedIn(answer, "host"), ({ isAvailable }) => isAvailable),
    ({ name }) => name,
  );
});

const Host = Schema.Struct({ name: Registrar.HostName, addresses: Schema.Array(Address) });

/** Every status of RFC 5731. */
const everyStatus = [
  "clientDeleteProhibited",
  "clientHold",
  "clientRenewProhibited",
  "clientTransferProhibited",
  "clientUpdateProhibited",
  "inactive",
  "ok",
  "pendingCreate",
  "pendingDelete",
  "pendingRenew",
  "pendingTransfer",
  "pendingUpdate",
  "serverDeleteProhibited",
  "serverHold",
  "serverRenewProhibited",
  "serverTransferProhibited",
  "serverUpdateProhibited",
] as const;

/** Every status of RFC 3915. */
const everyPhase = [
  "addPeriod",
  "autoRenewPeriod",
  "pendingDelete",
  "pendingRestore",
  "redemptionPeriod",
  "renewPeriod",
  "transferPeriod",
] as const;

const Found = Schema.Struct({
  name: Registrar.HostName,
  /** The registrar that has it. */
  owner: Schema.String,
  statuses: Schema.Array(Schema.Literals(everyStatus)),
  registrant: Schema.UndefinedOr(Schema.String),
  contacts: Schema.Array(Schema.Struct({ type: Schema.String, id: Schema.String })),
  /** Where it leads, with the addresses that the registry keeps with that. */
  nameservers: Schema.Array(Host),
  /** The name servers below it. */
  subordinates: Schema.Array(Registrar.HostName),
  expiresOn: Schema.UndefinedOr(Domain.CalendarDate),
  /** When something of it last changed. */
  updatedAt: Schema.UndefinedOr(Schema.DateTimeUtcFromString),
  authCode: Schema.UndefinedOr(Schema.Redacted(Schema.String)),
  /** What becomes of it after it was deleted, or after it has expired (RFC 3915). */
  phases: Schema.Array(Schema.Literals(everyPhase)),
  keys: Schema.Array(Registrar.SigningKey),
});
export type Found = typeof Found.Type;

const statusesIn = (parent: Element, prefix: "domain" | "rgp", name: string): ReadonlyArray<string> =>
  Array.map(childrenOf(parent, prefix, name), ({ attributes }) => attributes["s"] ?? "");

const addressesIn = (parent: Element, prefix: "domain" | "host", name: string): ReadonlyArray<string> =>
  Array.map(childrenOf(parent, prefix, name), (one) => inShort(textOf(one)));

/** The registry writes a day as the beginning of a moment, and wants to be told the same one. */
const dayOf = (moment: string | undefined): string | undefined =>
  moment === undefined ? undefined : String.slice(0, 10)(moment);

const keyIn = (data: Element) => ({
  keyTag: Number(textIn(data, "secDNS", "keyTag")),
  algorithm: Number(textIn(data, "secDNS", "alg")),
  digestType: Number(textIn(data, "secDNS", "digestType")),
  digest: String.toUpperCase(textIn(data, "secDNS", "digest") ?? ""),
});

const foundIn = (info: Element, extension: Option.Option<Element>): Effect.Effect<Found, Failure.ModuleError> => {
  const servers = Array.fromOption(within(info, "domain", "ns"));
  const authCode = textIn(info, "domain", "authInfo", "pw");
  const beside = (prefix: "rgp" | "secDNS") =>
    Array.fromOption(Option.flatMap(extension, (one) => within(one, prefix, "infData")));
  return Schema.decodeUnknownEffect(Found)({
    name: textIn(info, "domain", "name"),
    owner: textIn(info, "domain", "clID"),
    statuses: statusesIn(info, "domain", "status"),
    registrant: textIn(info, "domain", "registrant"),
    contacts: Array.map(childrenOf(info, "domain", "contact"), (one) => ({
      type: one.attributes["type"],
      id: textOf(one),
    })),
    nameservers: Array.flatMap(servers, (ns) => [
      ...Array.map(textsIn(ns, "domain", "hostObj"), (name) => ({ name, addresses: [] })),
      ...Array.map(childrenOf(ns, "domain", "hostAttr"), (one) => ({
        name: textIn(one, "domain", "hostName"),
        addresses: addressesIn(one, "domain", "hostAddr"),
      })),
    ]),
    subordinates: textsIn(info, "domain", "host"),
    expiresOn: dayOf(textIn(info, "domain", "exDate")),
    updatedAt: textIn(info, "domain", "upDate"),
    authCode: authCode === undefined ? undefined : Redacted.make(authCode),
    phases: Array.flatMap(beside("rgp"), (one) => statusesIn(one, "rgp", "rgpStatus")),
    keys: Array.flatMap(beside("secDNS"), (one) => Array.map(childrenOf(one, "secDNS", "dsData"), keyIn)),
  }).pipe(Effect.catch(() => Failure.undocumented));
};

/** What the registry tells of a domain, or nothing if there is no such domain at all. */
export const looked = Effect.fnUntraced(function* ({ ask }: Session, name: HostName) {
  const answer = yield* ask(
    element("info", rooted("domain", "info", having({ hosts: "all" }, element("domain:name", name)))),
  );
  if (answer.code === 2303) return Option.none<Found>();
  const { data, extension } = yield* done(answer);
  const info = Option.flatMap(data, (one) => within(one, "domain", "infData"));
  return yield* Option.match(info, {
    onNone: () => Failure.undocumented,
    onSome: (one) => Effect.asSome(foundIn(one, extension)),
  });
});

/** The same of a domain of the operator. */
export const ours = Effect.fnUntraced(function* (session: Session, name: HostName) {
  const found = yield* looked(session, name);
  if (Option.isNone(found)) return yield* Failure.refused("The registry has no such domain.");
  if (!session.isOurs(found.value.owner)) return yield* Failure.refused("Another registrar has the domain.");
  return found.value;
});

const isLocked = ({ statuses }: Pick<Found, "statuses">): boolean =>
  Array.contains(statuses, "clientTransferProhibited") || Array.contains(statuses, "serverTransferProhibited");

/** Whether a domain was deleted, and can still be had back or is about to go for good. */
export const isBeingDeleted = ({ phases, statuses }: Found): boolean =>
  Array.contains(statuses, "pendingDelete") ||
  Array.isReadonlyArrayNonEmpty(Array.intersection(phases, ["redemptionPeriod", "pendingRestore", "pendingDelete"]));

const gone = Registrar.didNotCome("The registry has no such domain.");

const informationOf = (found: Found): Registrar.Information => {
  if (Array.contains(found.statuses, "pendingCreate")) return Registrar.beingRegistered;
  // In its last days nobody gets it back. Where the registry does not say how far it is, that is not known.
  const isLost = Array.contains(found.phases, "pendingDelete");
  return {
    status: isLost ? "cancelled" : isBeingDeleted(found) ? "expired" : "active",
    expiresOn: found.expiresOn ?? null,
    nameservers: Array.map(found.nameservers, ({ name }) => name),
    isLocked: isLocked(found),
  };
};

const Request = Schema.Struct({
  status: Schema.Literals([
    "pending",
    "clientApproved",
    "clientCancelled",
    "clientRejected",
    "serverApproved",
    "serverCancelled",
  ]),
  since: Schema.UndefinedOr(Domain.CalendarDate),
});

/** What became of our last request for a domain, if the last one was ours. Registries tell only those who are part of it. */
const requested = Effect.fnUntraced(function* ({ ask, isOurs }: Session, name: HostName) {
  const answer = yield* ask(transferring("query", rooted("domain", "transfer", element("domain:name", name))));
  if (!isDone(answer)) return Option.none<Registrar.Information>();
  const data = Option.flatMap(answer.data, (one) => within(one, "domain", "trnData"));
  if (Option.isNone(data)) return yield* Failure.undocumented;
  if (!isOurs(textIn(data.value, "domain", "reID"))) return Option.none<Registrar.Information>();
  const { since, status } = yield* Schema.decodeUnknownEffect(Request)({
    status: textIn(data.value, "domain", "trStatus"),
    since: dayOf(textIn(data.value, "domain", "reDate")),
  }).pipe(Effect.catch(() => Failure.undocumented));
  const outcomes = {
    pending: Option.some(Registrar.waitingFor("release", since ?? null)),
    clientApproved: Option.none(),
    serverApproved: Option.none(),
    clientRejected: Option.some(Registrar.didNotCome("The registrar that has the domain has rejected the transfer.")),
    clientCancelled: Option.some(Registrar.didNotCome("The transfer was cancelled.")),
    serverCancelled: Option.some(Registrar.didNotCome("The registry has cancelled the transfer.")),
  } satisfies Record<typeof status, Option.Option<Registrar.Information>>;
  return outcomes[status];
});

const elsewhere: Registrar.Information = {
  status: "transferred_away",
  expiresOn: null,
  nameservers: [],
  isLocked: null,
};

/** What is known of a domain, wherever it is. Some registries tell nothing of one that another registrar has. */
export const find = (session: Session, name: HostName): Effect.Effect<Registrar.Information, Failure.ModuleError> =>
  Registrar.findOrAwait(
    Effect.flatMap(
      looked(session, name),
      Option.match({
        onNone: () => Effect.succeed(gone),
        onSome: (found) =>
          session.isOurs(found.owner)
            ? Effect.succeed(informationOf(found))
            : Effect.map(
                requested(session, name),
                Option.getOrElse(() => elsewhere),
              ),
      }),
    ),
    requested(session, name),
  );

/** The addresses of a name server that is an object of its own (RFC 5732), or nothing if there is no such one. */
export const hostAt = Effect.fnUntraced(function* ({ ask }: Session, name: HostName) {
  const answer = yield* ask(element("info", rooted("host", "info", element("host:name", name))));
  if (answer.code === 2303) return Option.none<typeof Host.Type>();
  const { data } = yield* done(answer);
  const info = Option.flatMap(data, (one) => within(one, "host", "infData"));
  if (Option.isNone(info)) return yield* Failure.undocumented;
  return yield* Schema.decodeUnknownEffect(Host)({
    name: textIn(info.value, "host", "name"),
    addresses: addressesIn(info.value, "host", "addr"),
  }).pipe(
    Effect.asSome,
    Effect.catch(() => Failure.undocumented),
  );
});

/** The addresses in the form in which those of the registry are read. */
export const shortened = Array.map((address: Address) => inShort(address));

export const addressOf = (name: "domain:hostAddr" | "host:addr", address: string): Element =>
  having({ ip: String.includes(":")(address) ? "v6" : "v4" }, element(name, address));
