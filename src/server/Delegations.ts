/** What other name servers would answer for a domain, so that nothing is missing when it is led to them. */
import { Array, Effect, Equal, HashSet, Match, Option, Predicate, Schema, String } from "effect";
import type * as Dns from "effect/net/Dns";
import * as NetAddress from "effect/net/NetAddress";

import { Delegation, type DelegationInput } from "#domain/Domains";
import type { CustomerId } from "#domain/Ids";
import type { Proof } from "#domain/SiteCertificates";
import type { HostName } from "#domain/Text";
import { isRunningService, LiveDomainStatus } from "#domain/Vocabulary";
import { type Compared, ZoneRecord } from "#domain/Zone";
import * as ZoneFile from "#domain/ZoneFile";

import { Database } from "./database/Database.ts";
import * as Domains from "./Domains.ts";
import * as Limits from "./Limits.ts";
import * as Management from "./Management.ts";
import { logged } from "./Modules.ts";
import { NameServers, withoutDot } from "./modules/NameServers.ts";
import type { PanelZone } from "./modules/Panel.ts";
import { auditAccount, inquiry, operation, withAccount } from "./Operation.ts";
import * as OwnNameservers from "./OwnNameservers.ts";
import { about, type Errand, heldOf, running } from "./Provisioning.ts";
import { domainAt, type Subject } from "./Registrars.ts";

/** Each comparison asks for up to as many records as a domain can have. */
const comparisons: Limits.Limit = { limit: 20, window: "1 hour" };

/** Whoever waits for them waits for this at most. */
const patience = "20 seconds";

/** What is asked for in the domain name system. The rest only the registrar knows. */
const Askable = Schema.Struct({
  host: Schema.String,
  _tag: Schema.Literals(["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "CAA", "NS"]),
});
const isAskable = Schema.is(Askable);

/** What a record of the domain name system says, as it stands among those of a domain. */
const saidBy = Match.type<Dns.DnsRecord>().pipe(
  Match.tags({
    A: ({ address }) => ({ _tag: "A", address: NetAddress.formatIp(address) }),
    AAAA: ({ address }) => ({ _tag: "AAAA", address: NetAddress.formatIp(address) }),
    CNAME: ({ target }) => ({ _tag: "CNAME", target: withoutDot(target) }),
    MX: ({ exchange, priority }) => ({ _tag: "MX", priority, target: withoutDot(exchange) }),
    TXT: ({ chunks }) => ({ _tag: "TXT", text: Array.join(chunks, "") }),
    SRV: ({ port, priority, target, weight }) => ({ _tag: "SRV", priority, weight, port, target: withoutDot(target) }),
    CAA: ({ critical, tag, value }) => ({ _tag: "CAA", rule: tag, value, isCritical: critical }),
  }),
  Match.orElse(() => null),
);

const nameOf = (domain: HostName, { host }: Pick<ZoneRecord, "host">) => (host === "@" ? domain : `${host}.${domain}`);

/** What name servers say of the name and the kind of a record. Nothing if they do not answer. */
const answersFor = (
  dns: Dns.Dns["Service"],
  delegatesOf: (name: string) => Effect.Effect<Option.Option<ReadonlyArray<string>>>,
  name: string,
  { _tag, host, ttl }: ZoneRecord & typeof Askable.Type,
): Effect.Effect<ReadonlyArray<ZoneRecord> | null> => {
  const among = Array.flatMap((said: object | null) =>
    Option.toArray(Schema.decodeUnknownOption(ZoneRecord)({ ...said, host, ttl })),
  );
  const said =
    _tag === "NS"
      ? Effect.map(
          delegatesOf(name),
          Option.map((targets) => among(Array.map(targets, (target) => ({ _tag, target: withoutDot(target) })))),
        )
      : dns.resolve(name, _tag).pipe(
          Effect.map((records) => among(Array.map(records, saidBy))),
          Effect.catchIf(
            ({ reason }) => reason === "NotFound",
            () => Effect.succeed([]),
          ),
          Effect.option,
        );
  return Effect.map(said, Option.getOrNull);
};

/**
 * The records that the hosting of a domain here answers for it, if these name servers are those of that and the panel lets
 * others be put there.
 */
const zoneAt = Effect.fnUntraced(function* (subject: Subject, nameservers: Delegation, errand: Errand) {
  const { customerId } = subject;
  const domain = yield* domainAt(subject);
  const [own, hostings] = yield* inquiry(
    Effect.all([OwnNameservers.ofDomain(domain), OwnNameservers.hostingsOf(domain)]),
  );
  const isOwn = Equal.equals(HashSet.fromIterable(own), HashSet.fromIterable(nameservers));
  if (!isOwn) return null;
  // An add-on has the domain of its service, and some services have no account anywhere.
  const accounts = Array.filter(
    hostings,
    ({ product, server, status }) =>
      isRunningService(status) && Predicate.isNotNullish(product?.module) && Predicate.isNotNull(server),
  );
  const placed = yield* Effect.forEach(accounts, ({ id }) => running({ customerId, id }, errand));
  return Option.getOrNull(
    Array.findFirst(placed, ({ module, panel, serverId, service }) =>
      Option.map(Option.fromUndefinedOr(panel.zone), ({ add, takes }) => ({
        takes,
        add: (records: ReadonlyArray<ZoneRecord>) =>
          add({ ...heldOf(service), domain: domain.name }, records).pipe(
            logged(module, "addRecords", domain.name, about(customerId, service.id, serverId)),
          ),
      })),
    ),
  );
});

/** Nothing if it is not known whether there is one. */
type Zone = Option.Option<Pick<PanelZone, "takes"> | null>;

/** A CNAME stands alone, so the domain itself, whose name servers are written there, has none. */
const canStand = ({ _tag, host }: ZoneRecord) => _tag !== "CNAME" || host !== "@";

/** What an account has from the start and a record cannot stand beside. */
const inTheWay = ({ _tag }: ZoneRecord) => (_tag === "CNAME" ? (["A", "AAAA"] as const) : (["CNAME"] as const));

/** Compares a record with what name servers answer, and tells whether it can be copied if they answer nothing. */
const compared = Effect.fnUntraced(function* (
  dns: Dns.Dns["Service"],
  record: ZoneRecord,
  name: string,
  found: ReadonlyArray<ZoneRecord> | null,
  zone: Zone,
) {
  const isMissing = found !== null && Array.isReadonlyArrayEmpty(found);
  if (!isMissing) return { record, found, canBeCopied: false };
  if (Option.isNone(zone)) return { record, found, canBeCopied: null };
  const isTaken = canStand(record) && (zone.value?.takes(record) ?? false);
  const others = isTaken
    ? yield* Effect.forEach(inTheWay(record), (kind) => Effect.option(dns.resolve(name, kind)))
    : [];
  return {
    record,
    found,
    canBeCopied: isTaken && !Array.some(others, Option.exists(Array.isReadonlyArrayNonEmpty)),
  };
});

/** What these name servers answer for each record of a domain. */
const compareWith = Effect.fnUntraced(function* (subject: Subject, nameservers: Delegation, zone: Zone) {
  yield* Limits.allow(["comparison", subject.id], comparisons);
  const { name } = yield* domainAt(subject);
  const { records } = yield* Management.records(subject);
  const asked = Array.filter(records ?? [], isAskable);
  const { among, delegatesOf } = yield* NameServers;
  const found = yield* among(nameservers).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeedNone,
        onSome: (dns) =>
          Effect.asSome(
            Effect.forEach(
              asked,
              (record) => {
                const host = nameOf(name, record);
                return Effect.flatMap(
                  answersFor(dns, (delegated) => delegatesOf(nameservers, delegated), host, record),
                  (answers) => compared(dns, record, host, answers, zone),
                );
              },
              { concurrency: 10 },
            ),
          ),
      }),
    ),
    Effect.scoped,
    Effect.timeoutOption(patience),
    Effect.map(Option.flatten),
  );
  return Option.getOrElse(found, () =>
    Array.map(asked, (record): Compared => ({ record, found: null, canBeCopied: false })),
  );
});

/** The same for whoever looks at it. Where the domain is hosted here, it says what of the rest can be copied there. */
export const compare = Effect.fn("Delegations.compare")(function* (subject: Subject, nameservers: Delegation) {
  return yield* compareWith(subject, nameservers, yield* Effect.option(zoneAt(subject, nameservers, "look")));
});

/** Copies what is missing to where a domain is hosted here, so that it is there before the domain is. */
const copyMissing = Effect.fnUntraced(function* (subject: Subject, nameservers: Delegation) {
  const zone = yield* zoneAt(subject, nameservers, "change");
  if (Predicate.isNull(zone)) return;
  const lines = yield* compareWith(subject, nameservers, Option.some(zone));
  const missing = Array.flatMap(lines, ({ canBeCopied, record }) => (canBeCopied === true ? [record] : []));
  if (Array.isReadonlyArrayEmpty(missing)) return;
  yield* zone.add(missing);
  const domain = yield* domainAt(subject);
  yield* operation(
    withAccount(subject.customerId)(
      auditAccount({ _tag: "RecordsCopied", ...Domains.reference(domain), added: missing }),
    ),
  );
});

/** For how many seconds others may remember a record that an authority looks at once or twice. */
const briefly = 300;

/** The record that proves that a name is somebody's, as it stands among those of a domain above it. */
const proving = (domain: HostName, { host, type, value }: RecordProof) =>
  Schema.decodeUnknownOption(ZoneRecord)({
    _tag: type,
    host: host === domain ? "@" : String.slice(0, -domain.length - 1)(host),
    ttl: briefly,
    ...(type === "CNAME" ? { target: value } : { text: value }),
  });

type RecordProof = Extract<Proof, { readonly _tag: "Record" }>;

/**
 * Enters a record that proves that a name is a customer's, where wsctl keeps the records of its domain: at the panel of its
 * hosting if that answers for it, or else at its registrar. Answers whether that could be done.
 */
export const enter = Effect.fn("Delegations.enter")(function* (customerId: CustomerId, proof: RecordProof) {
  const among = yield* inquiry(
    Database.use(({ read }) =>
      read.query.domains.findMany({ where: { customerId, status: { in: [...LiveDomainStatus.literals] } } }),
    ),
  );
  const isBelow = (name: string) => String.endsWith(`.${name}`)(`.${proof.host}`);
  const [above, ...others] = Array.filter(among, ({ name }) => isBelow(name));
  if (above === undefined) return false;
  const { id, name, nameservers } = Array.reduce(others, above, (nearest, one) =>
    one.name.length > nearest.name.length ? one : nearest,
  );
  const record = proving(name, proof);
  if (Option.isNone(record)) return false;
  const subject = { customerId, id };
  const answering = Schema.decodeOption(Delegation)(nameservers);
  const zone = Option.isSome(answering) ? yield* zoneAt(subject, answering.value, "change") : null;
  if (zone === null) yield* Management.addRecords(subject, [record.value]);
  else if (zone.takes(record.value)) yield* zone.add([record.value]);
  else return false;
  return true;
});

/** Leads a domain to other name servers, and copies there before what they lack, if somebody wants that. */
export const lead = Effect.fn("Delegations.lead")(function* (
  subject: Subject,
  { copiesMissing, nameservers }: DelegationInput,
) {
  if (copiesMissing && nameservers !== null) yield* copyMissing(subject, nameservers);
  yield* Management.setNameservers(subject, nameservers);
});

/** The records of a domain as a zone file. */
export const zoneFile = Effect.fn("Delegations.zoneFile")(function* (subject: Subject) {
  const { name } = yield* domainAt(subject);
  const { others, records } = yield* Management.records(subject);
  return ZoneFile.write(name, records ?? [], others);
});
