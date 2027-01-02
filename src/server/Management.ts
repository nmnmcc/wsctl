/**
 * What customers and staff manage of a domain at its registrar while it runs.
 * The registrar has the only record of most of it, and is asked each time.
 */
import { Array, Effect, Equal, Match, Option, Predicate, Record, Schema, Struct } from "effect";
import { RateLimiter } from "effect/persistence";

import type { Answers } from "#domain/CustomFields";
import type { Arrival, Delegation, DomainOutcome, DomainsChange, Verification } from "#domain/Domains";
import { reasonOf, Refused } from "#domain/Errors";
import { isAmong, parting, type Passages } from "#domain/ForwardConsents";
import {
  apart,
  Contacts,
  type ContactsChange,
  type ContactsInput,
  type DomainContacts,
  type InRoles,
  inRoles,
  isSamePerson,
  onlyRegistrant,
  Registrant,
} from "#domain/Registrant";
import { parametersOf } from "#domain/RegistryFields";
import { passingOn, redirecting, type WebLead } from "#domain/SiteLeads";
import type { HostName } from "#domain/Text";
import type { DomainExtra } from "#domain/Vocabulary";
import {
  changed,
  differenceOf,
  type Forward,
  type ForwardingView,
  type ForwardsChange,
  type ForwardsInput,
  hindering,
  hostBelow,
  type HostInput,
  type HostLabel,
  labelOf,
  type OwnHosts,
  type RegistryTag,
  shortly,
  type ZoneChange,
  type ZoneInput,
  type ZoneRecord,
  type ZoneView,
} from "#domain/Zone";

import { Actor, asCustomer } from "./Actor.ts";
import * as Domains from "./Domains.ts";
import * as ForwardConsents from "./ForwardConsents.ts";
import { refuse } from "./Ledger.ts";
import { type ModuleError, refused } from "./modules/ModuleError.ts";
import { NameServers } from "./modules/NameServers.ts";
import { auditAccount, inPart, inquiry, ofAccount, Office, operation, withAccount } from "./Operation.ts";
import { type PlacedRegistrant, verifyRegistrant } from "./Places.ts";
import { abilitiesOf } from "./plugins/Registry.ts";
import * as Registrants from "./Registrants.ts";
import { allow, byHand, consult, domainAt, inState, offered, perform, type Subject } from "./Registrars.ts";
import * as RegistryFields from "./RegistryFields.ts";
import * as Signing from "./Signing.ts";

/** Records where a domain leads now. Whatever was wanted before is done by that, or nobody wants it any more. */
export const ledTo = ({ arrival, id }: Domains.Domain, nameservers: ReadonlyArray<HostName>) =>
  Domains.update(id, { nameservers, hostingId: null, arrival: { ...arrival, nameservers: null } });

/** Has the registrar lead a domain elsewhere, or with nothing to its own name servers. */
export const applyNameservers = (subject: Subject, nameservers: Delegation | null) =>
  perform(subject, {
    name: "nameservers",
    begin: ({ name }) => Effect.map(NameServers, (servers) => ({ name, servers })),
    ask: (registrar, { name, servers }) =>
      Effect.gen(function* () {
        yield* Signing.staysSigned(registrar, servers, name, nameservers);
        yield* registrar.setNameservers(name, nameservers ?? []);
        if (Predicate.isNotNull(nameservers)) return nameservers;
        // Which ones are its own is for the registrar to say.
        const known = yield* Effect.option(registrar.find(name));
        return Option.match(known, { onNone: () => [], onSome: Struct.get("nameservers") });
      }),
    record: ledTo,
  });

/** Keeps what a domain is to have that is still to come. Its registrar is told of it once it is there. */
const prepare = (
  { customerId, id }: Subject,
  action: "contacts" | "lock" | "nameservers" | "unlock",
  wanted: Partial<Arrival>,
  values: Domains.Values = {},
) =>
  operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        const domain = yield* Domains.domainFrom(id);
        yield* inState(action)(domain);
        yield* Domains.update(id, { ...values, arrival: { ...domain.arrival, ...wanted } });
        yield* auditAccount({ _tag: "DomainActed", ...Domains.reference(domain), action });
      }),
    ),
  );

export const setNameservers = Effect.fn("Management.setNameservers")(function* (
  subject: Subject,
  nameservers: Delegation | null,
) {
  const domain = yield* domainAt(subject);
  yield* Domains.isExpected(domain)
    ? prepare(subject, "nameservers", { nameservers: nameservers ?? [] }, { hostingId: null })
    : Predicate.isNull(domain.registrar)
      ? byHand(subject, "nameservers", (found) => ledTo(found, nameservers ?? []))
      : applyNameservers(subject, nameservers);
});

/** Locks a domain against transfers to other registrars, or unlocks it. */
export const applyLock = (subject: Subject, isLocked: boolean) =>
  perform(subject, {
    name: isLocked ? "lock" : "unlock",
    begin: ({ name }) => Effect.succeed(name),
    ask: (registrar, name) => registrar.setLock(name, isLocked),
    record: () => Effect.void,
  });

export const setLock = Effect.fn("Management.setLock")(function* (subject: Subject, isLocked: boolean) {
  yield* Domains.isExpected(yield* domainAt(subject))
    ? prepare(subject, isLocked ? "lock" : "unlock", { isLocked })
    : applyLock(subject, isLocked);
});

/** The code that lets a domain go to another registrar. Nothing if the registrar mails it to the registrant. */
export const authCode = (subject: Subject) =>
  perform(subject, {
    name: "authCode",
    begin: ({ name }) => Effect.succeed(name),
    ask: (registrar, name) => Effect.flatMap(offered(registrar.authCode), (tell) => tell(name)),
    record: () => Effect.void,
  });

/** Who looks after the domains of the operator, and whether whoever acts may choose somebody else. */
const operator = Effect.gen(function* () {
  const { settings } = yield* Office;
  const actor = yield* Actor;
  const { domainContact } = settings;
  return { contact: domainContact, hasOthers: Predicate.isNull(domainContact) || !asCustomer(actor) };
});

const written = Schema.encodeEffect(Registrant);
const nobodyElse = { admin: null, tech: null, billing: null };

/** The contacts of a domain as the registry has them. Without a registrar, or before it is there, only its registrant is known. */
export const contacts = Effect.fn("Management.contacts")(function* (subject: Subject) {
  const domain = yield* domainAt(subject);
  const { registrant, registrar } = domain;
  const { contact, hasOthers } = yield* inquiry(operator);
  if (Predicate.isNull(registrar) || Domains.isExpected(domain)) {
    const recorded = yield* Effect.orDie(written(registrant));
    return {
      contacts: { registrant: recorded, ...nobodyElse },
      hasOthers: false,
      onNewRegistrant: null,
      usual: null,
    } satisfies DomainContacts;
  }
  const { recorded, terms } = yield* consult(subject, "get contacts", allow("contacts"), (opened, { name }, nature) =>
    Effect.flatMap(offered(opened.contacts), ({ get }) =>
      Effect.map(get(name), (known) => ({ recorded: known, terms: Registrants.termsOf(name, nature) })),
    ),
  );
  const usual = Predicate.isNull(contact) ? null : yield* Effect.orDie(written(contact));
  return {
    contacts: hasOthers ? apart(recorded, usual) : { registrant: recorded.registrant, ...nobodyElse },
    hasOthers,
    onNewRegistrant: terms,
    usual: hasOthers ? usual : null,
  } satisfies DomainContacts;
});

/** Has the registrar give a domain these contacts, and what its registry asks beside them. */
export const applyContacts = (subject: Subject, input: InRoles<PlacedRegistrant>, refusesLock = false) =>
  perform(subject, {
    name: "contacts",
    begin: ({ arrival, extension, name, registrant, registrar, registryValues: fields }) =>
      Effect.gen(function* () {
        const { contact, hasOthers } = yield* operator;
        const { questions } = yield* RegistryFields.placeOf({ extension, registrar });
        const next = yield* Effect.orDie(written(input.registrant));
        return {
          name,
          answers: { fields, parameters: parametersOf(questions, fields) },
          all: inRoles(hasOthers ? input : onlyRegistrant(input.registrant), contact),
          next,
          // One that came from another registrar may have had somebody else there.
          isAnother: arrival.hasNewRegistrant || !isSamePerson(yield* Effect.orDie(written(registrant)), next),
        };
      }),
    ask: (registrar, { all, answers, isAnother, name, next }) =>
      Effect.gen(function* () {
        const { get, set } = yield* offered(registrar.contacts);
        const before = isAnother ? yield* get(name) : null;
        yield* set(name, all, answers, refusesLock);
        return before === null ? null : yield* Registrants.begun(registrar, name, before, next);
      }),
    record: (domain, begun) =>
      Effect.gen(function* () {
        const { arrival, id } = domain;
        yield* Domains.update(id, {
          registrant: input.registrant,
          arrival: { ...arrival, hasNewRegistrant: false },
        });
        if (begun !== null) yield* Registrants.begin(domain, begun, refusesLock);
      }),
  });

const placedOrNone = (part: keyof ContactsInput, contact: Registrant | null) =>
  contact === null ? Effect.succeed(null) : verifyRegistrant(contact).pipe(inPart(part));

const placed = ({ admin, billing, registrant, tech }: ContactsInput) =>
  Effect.all({
    registrant: verifyRegistrant(registrant).pipe(inPart("registrant")),
    admin: placedOrNone("admin", admin),
    tech: placedOrNone("tech", tech),
    billing: placedOrNone("billing", billing),
  });

export const setContacts = Effect.fn("Management.setContacts")(function* (subject: Subject, input: ContactsChange) {
  const kept = yield* placed(input);
  const domain = yield* domainAt(subject);
  yield* Domains.isExpected(domain)
    ? prepare(subject, "contacts", { hasNewRegistrant: true }, { registrant: kept.registrant })
    : Predicate.isNull(domain.registrar)
      ? byHand(subject, "contacts", ({ id }) => Domains.update(id, { registrant: kept.registrant }))
      : applyContacts(subject, kept, input.refusesLock);
});

/** What a domain has once these answers to what is asked of it are taken. */
const answeredOf = Effect.fnUntraced(function* (domain: Domains.Domain, answers: Answers) {
  return yield* RegistryFields.answeredAt(yield* RegistryFields.placeOf(domain), domain.registryValues, answers);
});

/** Tells the registry of a domain what it asks, with the contacts that it has already. */
const applyAnswers = (subject: Subject, answers: Answers) =>
  perform(subject, {
    name: "contacts",
    begin: (domain) =>
      Effect.map(answeredOf(domain, answers), ({ parameters, values }) => ({
        name: domain.name,
        values,
        parameters,
      })),
    ask: (registrar, { name, parameters, values }) =>
      Effect.gen(function* () {
        const { get, set } = yield* offered(registrar.contacts);
        const all = yield* Schema.decodeEffect(Contacts)(yield* get(name)).pipe(
          Effect.flatMap((recorded) => Effect.all(Record.map(recorded, verifyRegistrant))),
          Effect.catchTag(["SchemaError", "Refused"], () =>
            refused("The registrar has contacts that are incomplete. Enter the contacts of the domain first."),
          ),
        );
        // The registrant stays who they are, so that nothing is locked.
        yield* set(name, all, { fields: values, parameters }, false);
        return values;
      }),
    record: ({ id }, values) => Domains.update(id, { registryValues: values }),
  });

/**
 * Keeps what a registry asks of a domain as staff answer it now. The registrar
 * is told of it if the registry still takes it. What it does not is only kept,
 * as is everything about a domain that is not registered yet.
 */
export const answerRegistry = Effect.fn("Management.answerRegistry")(function* (subject: Subject, answers: Answers) {
  const domain = yield* domainAt(subject);
  const { isNews } = yield* inquiry(answeredOf(domain, answers));
  const abilities = yield* abilitiesOf(domain.registrar);
  const isTold =
    isNews && Domains.isInState("contacts", domain) && abilities !== null && Array.contains(abilities, "contacts");
  if (isTold) return yield* Effect.asVoid(applyAnswers(subject, answers));
  return yield* operation(
    withAccount(subject.customerId)(
      Effect.gen(function* () {
        const known = yield* Domains.domainFrom(subject.id);
        const { values } = yield* answeredOf(known, answers);
        yield* Domains.revise(known, { registryValues: values });
      }),
    ),
  );
});

/** Refuses an extra of a domain that does not have it. */
const owned = (extra: DomainExtra) => (domain: Domains.Domain) =>
  Domains.has(domain, extra) ? Effect.void : refuse("domain_extra_missing");

const allowOwned = (extra: Exclude<DomainExtra, "idProtection">) => (domain: Domains.Domain) =>
  Effect.andThen(allow(extra)(domain), owned(extra)(domain));

/** Where the names below a domain lead, as far as its registrar answers for them. */
export const records = (subject: Subject) =>
  consult(subject, "get records", allowOwned("records"), (registrar, { name }, { recordKinds: kinds }) =>
    Effect.gen(function* () {
      const { get } = yield* offered(registrar.records);
      return { ...(yield* get(name)), kinds } satisfies ZoneView;
    }),
  );

/** What a record says, for however long others may remember it. */
const said = (record: ZoneRecord) => Struct.omit(record, ["ttl"]);

/** Has the registrar keep other records for a domain, by those that it has now. */
const writeRecords = (
  subject: Subject,
  wanted: (now: ReadonlyArray<ZoneRecord>) => Effect.Effect<ReadonlyArray<ZoneRecord>, Refused>,
) =>
  perform(subject, {
    name: "records",
    begin: (domain) => Effect.as(owned("records")(domain), domain.name),
    ask: (registrar, name) =>
      Effect.gen(function* () {
        const { get, set } = yield* offered(registrar.records);
        const now = (yield* get(name)).records ?? [];
        const next = yield* wanted(now);
        const change = differenceOf(now, next);
        const isNews = change.added.length > 0 || change.removed.length > 0;
        if (isNews) yield* set(name, next);
        return isNews ? change : null;
      }),
    record: () => Effect.void,
    noted: (domain, change) =>
      change === null ? null : { _tag: "ZoneChanged", ...Domains.reference(domain), ...change },
  }).pipe(Effect.asVoid);

/** Has the registrar keep these records for a domain, and no others of their kinds. */
export const setRecords = (subject: Subject, { records: wanted }: ZoneInput) =>
  writeRecords(subject, () => Effect.succeed(wanted));

/** Puts records beside those that are there, unless one of them cannot stand there. */
export const addRecords = (subject: Subject, added: ReadonlyArray<ZoneRecord>) =>
  writeRecords(subject, (now) => {
    const isThere = (record: ZoneRecord) => Array.some(now, (other) => Equal.equals(said(other), said(record)));
    const missing = Array.filter(added, (record) => !isThere(record));
    const isHindered = Array.some(missing, (record) => Array.isReadonlyArrayNonEmpty(hindering(now, record)));
    return isHindered ? refuse("zone_changed") : Effect.succeed([...now, ...missing]);
  });

/** Puts records in the place of others. Whoever wants that may have looked at them a while ago, so it is refused if they are not there any more. */
export const changeRecords = (subject: Subject, change: ZoneChange) =>
  writeRecords(subject, (now) =>
    Effect.gen(function* () {
      const isThere = (record: ZoneRecord) => Array.some(now, (other) => Equal.equals(other, record));
      if (!Array.every(change.removed, isThere)) return yield* refuse("zone_changed");
      const next = changed(now, change);
      const inTheWay = Array.findFirst(change.added, (record) => hindering(next, record).length > 1);
      return Option.isSome(inTheWay)
        ? yield* new Refused({ rule: "zone_hindered", detail: shortly(inTheWay.value) })
        : next;
    }),
  );

/** Has whoever visits a domain come to a website, wherever its records led before. */
export const sendOn = (subject: Subject, site: HostName, web: WebLead) =>
  writeRecords(subject, (now) => Effect.succeed(changed(now, redirecting(now, site, web))));

/** To whom the mail of a domain goes on, and to whom it will once they agree. */
export const forwards = Effect.fn("Management.forwards")(function* (subject: Subject) {
  const { customerId, id } = subject;
  const told = yield* consult(subject, "get forwards", allowOwned("forwards"), (registrar, { name }) =>
    Effect.flatMap(offered(registrar.forwards), ({ get }) => get(name)),
  );
  const beside = yield* inquiry(ofAccount(customerId)(ForwardConsents.beside(ForwardConsents.atDomain(id))));
  return { ...told, ...beside } satisfies ForwardingView;
});

/**
 * Has the registrar send the mail of a domain to other addresses, by those that it has now. Whoever reads outside the
 * account is asked first, if somebody has to be.
 */
const writeForwards = (
  subject: Subject,
  asking: Effect.Effect<boolean, never, Actor>,
  wanted: (all: Passages<Forward>) => Effect.Effect<ForwardsChange, Refused>,
) =>
  Effect.gen(function* () {
    const place = ForwardConsents.atDomain(subject.id);
    const limiter = yield* RateLimiter.RateLimiter;
    yield* perform(subject, {
      name: "forwards",
      begin: (domain) =>
        Effect.gen(function* () {
          yield* owned("forwards")(domain);
          return { name: domain.name, consents: yield* ForwardConsents.prepare(place, yield* asking) };
        }),
      ask: (registrar, { consents, name }) =>
        Effect.gen(function* () {
          const { get, set } = yield* offered(registrar.forwards);
          const now = (yield* get(name)).forwards ?? [];
          const all = { now, awaited: consents.awaited };
          const parted = parting(all, yield* wanted(all), consents.familiar);
          yield* ForwardConsents.requireAsked(consents, parted).pipe(
            Effect.provideService(RateLimiter.RateLimiter, limiter),
          );
          const { added, removed } = parted.ready;
          yield* set(name, [...Array.filter(now, (one) => !isAmong(removed, one)), ...added]);
          return parted;
        }),
      record: (_, parted) => ForwardConsents.record(place, parted),
    });
  });

/** Has the registrar send the mail of a domain to these addresses, and to no others. What waits for its reader stays. */
export const setForwards = (subject: Subject, { forwards: wanted }: ForwardsInput) =>
  writeForwards(subject, ForwardConsents.isAsking, ({ now }) =>
    Effect.succeed({ added: wanted, removed: Array.filter(now, (one) => !isAmong(wanted, one)) }),
  );

/** Puts forwards in the place of others, as with records. */
export const changeForwards = (subject: Subject, change: ForwardsChange) =>
  writeForwards(subject, ForwardConsents.isAsking, ({ awaited, now }) =>
    Array.every(change.removed, (forward) => isAmong(now, forward) || isAmong(awaited, forward))
      ? Effect.succeed(change)
      : refuse("zone_changed"),
  );

/** Has the mail to some names at a domain go on to the same names at a website, wherever it went before. */
export const passOn = (subject: Subject, site: HostName, names: ReadonlyArray<string>) =>
  // The customer has ordered that, though nobody of them is here when it is done.
  writeForwards(subject, Effect.succeed(true), ({ now }) => Effect.succeed(passingOn(now, site, names)));

/** Has the mail go on to those who have agreed to that by now. */
export const passAgreed = Effect.fn("Management.passAgreed")(function* (subject: Subject) {
  const agreed = yield* inquiry(
    ofAccount(subject.customerId)(ForwardConsents.agreedAt(ForwardConsents.atDomain(subject.id))),
  );
  if (Array.isReadonlyArrayEmpty(agreed)) return;
  yield* writeForwards(subject, Effect.succeed(false), () => Effect.succeed({ added: agreed, removed: [] }));
});

/** Has the registrar hide the registrant of a domain that has this as an extra, and show whoever else has one. */
export const applyProtection = (subject: Subject) =>
  perform(subject, {
    name: "idProtection",
    begin: (domain) => Effect.succeed({ name: domain.name, isOn: Domains.has(domain, "idProtection") }),
    ask: (registrar, { isOn, name }) => Effect.flatMap(offered(registrar.idProtection), (set) => set(name, isOn)),
    record: () => Effect.void,
  });

/** Has the registrar forward nothing any more for a domain that does not have this as an extra. */
export const applyForwards = (subject: Subject) =>
  perform(subject, {
    name: "forwards",
    begin: (domain) => Effect.succeed({ name: domain.name, isOn: Domains.has(domain, "forwards") }),
    ask: (registrar, { isOn, name }) =>
      isOn ? Effect.void : Effect.flatMap(offered(registrar.forwards), ({ set }) => set(name, [])),
    record: () => Effect.void,
  });

/** Whether the registrant has proven that they read their mail, and who still has to agree to a new one. */
export const verification = (subject: Subject) =>
  consult(subject, "get verification", allow("verification"), (registrar, domain) =>
    Effect.gen(function* () {
      const { get } = yield* offered(registrar.verification);
      const { change, isVerified } = yield* get(domain.name);
      return {
        isVerified,
        change:
          change === null ? null : { until: change.until, waitsFor: Registrants.awaited(domain, change.waitsFor) },
      } satisfies Verification;
    }),
  );

/** Has the registrar ask once more whoever has not answered yet. */
export const resendVerification = (subject: Subject) =>
  perform(subject, {
    name: "verification",
    begin: ({ name }) => Effect.succeed(name),
    ask: (registrar, name) => Effect.flatMap(offered(registrar.verification), ({ resend }) => resend(name)),
    record: () => Effect.void,
  });

/** The name servers below a domain. */
export const hosts = Effect.fn("Management.hosts")(function* (subject: Subject) {
  const { name } = yield* domainAt(subject);
  const all = yield* consult(subject, "list hosts", allow("hosts"), (registrar) =>
    Effect.flatMap(offered(registrar.hosts), ({ list }) => list(name)),
  );
  if (all === null) return { hosts: null } satisfies OwnHosts;
  const served = yield* inquiry(ofAccount(subject.customerId)(Domains.ledTo(Array.map(all, Struct.get("name")))));
  return {
    hosts: Array.getSomes(
      Array.map(all, ({ addresses, name: host }) =>
        Option.map(labelOf(host, name), (label) => ({
          label,
          addresses,
          domains: Array.countBy(served, ({ nameservers }) => Array.contains(nameservers, host)),
        })),
      ),
    ),
  } satisfies OwnHosts;
});

/** Registers a name server below a domain, or gives it other addresses. */
export const setHost = (subject: Subject, { addresses, label }: HostInput) =>
  perform(subject, {
    name: "hosts",
    begin: ({ name }) => Effect.succeed(name),
    ask: (registrar, name) =>
      Effect.flatMap(offered(registrar.hosts), ({ put }) => put(name, { name: hostBelow(label, name), addresses })),
    record: () => Effect.void,
  });

/** Deletes a name server below a domain. The registry would not find those domains any more that use it. */
export const removeHost = (subject: Subject, label: HostLabel) =>
  perform(subject, {
    name: "hosts",
    begin: ({ name }) =>
      Effect.gen(function* () {
        const served = yield* Domains.ledTo([hostBelow(label, name)]);
        return Array.isReadonlyArrayEmpty(served) ? name : yield* refuse("in_use");
      }),
    ask: (registrar, name) =>
      Effect.flatMap(offered(registrar.hosts), ({ remove }) => remove(name, hostBelow(label, name))),
    record: () => Effect.void,
  });

/** Gives a domain of the United Kingdom to another registrar. It is gone from here at once. */
export const release = (subject: Subject, tag: RegistryTag) =>
  perform(subject, {
    name: "release",
    begin: ({ name }) => Effect.succeed(name),
    ask: (registrar, name) => Effect.flatMap(offered(registrar.release), (give) => give(name, tag)),
    record: (domain) => Domains.ended(domain, "transferred_away"),
  });

/**
 * Stops a transfer that is under way, as long as the registrar can. The domain then waits as it did before, so that the
 * transfer can begin again, or its order be withdrawn. `tell` says it to the customer.
 */
export const recall = <E, R>(
  subject: Subject,
  reason: string,
  tell: (domain: Domains.Domain) => Effect.Effect<unknown, E, R>,
) =>
  perform(subject, {
    name: "recall",
    begin: ({ name }) => Effect.succeed(name),
    ask: (registrar, name) => Effect.flatMap(offered(registrar.recall), (stop) => stop(name)),
    record: (domain) =>
      Effect.andThen(
        Domains.update(domain.id, { status: "pending", course: null, transferFailure: reason }),
        tell(domain),
      ),
  });

/** Has the registry delete a domain before it expires. */
export const remove = (subject: Subject) =>
  perform(subject, {
    name: "removal",
    begin: ({ name }) => Effect.succeed(name),
    ask: (registrar, name) => Effect.flatMap(offered(registrar.removal), (dismiss) => dismiss(name)),
    record: (domain) => Domains.ended(domain, "cancelled"),
  });

/** Does with one domain what is done with many. */
const changeOne = (subject: Subject, change: DomainsChange) =>
  Match.valueTags(change, {
    Nameservers: ({ nameservers }) => setNameservers(subject, nameservers),
    Lock: ({ isLocked }) => Effect.asVoid(setLock(subject, isLocked)),
    Contacts: ({ contacts: wanted }) => setContacts(subject, wanted),
    AutoRenew: ({ isAutomatic }) =>
      operation(withAccount(subject.customerId)(Domains.setAutoRenew(subject.id, isAutomatic))),
  });

/**
 * Does the same with each of many domains, as with each alone, and tells how
 * it went with each. What one registrar refuses does not keep the others from
 * being changed.
 */
export const changeMany = Effect.fn("Management.changeMany")(function* (
  domains: ReadonlyArray<Subject & { readonly name: HostName }>,
  change: DomainsChange,
  told: <A, E, R>(effect: Effect.Effect<A, E | ModuleError, R>) => Effect.Effect<A, E | Refused, R>,
) {
  // An address that is wrong is so for all of them, so none is changed before it is right.
  if (change._tag === "Contacts") yield* placed(change.contacts);
  return yield* Effect.forEach(
    domains,
    ({ name, ...subject }) =>
      told(changeOne(subject, change)).pipe(
        Effect.as(null),
        Effect.catchTag("Refused", (refusal) => Effect.succeed(reasonOf(refusal))),
        Effect.map((refusal): DomainOutcome => ({ id: subject.id, name, refused: refusal })),
      ),
    // A registrar answers a few questions at once, and not a hundred.
    { concurrency: 4 },
  );
});
