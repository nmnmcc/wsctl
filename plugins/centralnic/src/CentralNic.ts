/**
 * CentralNic Reseller, which was RRPproxy. All commands go to one address, as
 * forms, which keeps the password and the contacts out of it. What is known of
 * the service comes from its documentation and from its own client, which is
 * open source: that tells how a command is posted, and that times are in UTC.
 *
 * It renews domains by itself, unless a domain has another mode. Here every
 * domain has one in which it ends, so that nobody pays for a year that wsctl
 * has not ordered.
 */
import { Domain, Failure, Http, Registrar, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  BigDecimal,
  Clock,
  DateTime,
  Effect,
  Equal,
  HashMap,
  Option,
  pipe,
  Predicate,
  Record,
  Ref,
  Schema,
  SchemaTransformation,
  String,
  Struct,
} from "effect";
import { HttpClientRequest } from "effect/http";

import { answersFor, answersToTransfer, attributes } from "./attributes.ts";
import { all, numbered, one, type Parameters, read, several, type Told, withoutSecrets, written } from "./commands.ts";
import { lineOf, recordIn } from "./records.ts";

const Settings = Schema.Struct({
  /** The name with which the operator signs in there. */
  account: Setting.Line,
  password: Setting.Secret,
  sandbox: Setting.Flag,
});

/** An account that sends more than one command in a second may be locked for some minutes. */
const pause = 1000;
/** For how many names the prices may be asked at once. */
const mostNames = 30;
/** How many entries of a list are told at once. It tells no more by itself either. */
const mostEntries = 1000;

/** The name servers of CentralNic, for domains that use no others. */
const ownServers = Array.map(["ns1.dnsres.net", "ns2.dnsres.net", "ns3.dnsres.net"], (name) =>
  Domain.HostName.make(name),
);
const isOwnServer = String.endsWith(".dnsres.net");

/** Below these a domain can be told to go on for one more year when it ends, but not renewed before. */
const withoutRenewals = String.split(" ")("at be ch co.za de dk hu is it jp li lu my nl ru sk su ua xn--p1ai");

/** Below these somebody else gets a domain by a command of its own. */
const withTrade = String.split(" ")(
  "am at be ch cn co.za com.au dm es fi gr hk ie it li lu ma net.au no nu org.au pt sg travel",
);

/** Below these a code for a transfer has to be made first. */
const withNewCodes = ["be", "de", "eu", "no"];

const isBelow = (name: Domain.HostName, extensions: ReadonlyArray<string>): boolean =>
  Array.some(extensions, (extension) => String.endsWith(`.${extension}`)(name));

/** The mode in which a domain ends with what is paid. */
const ends = "AUTOEXPIRE";
/** The mode in which it goes on for one year, and then ends. */
const goesOnOnce = "RENEWONCETHENAUTOEXPIRE";
/** The mode that a domain has after it was restored. */
const goesOnAgain = "RENEWONCE";
/** The modes in which one more year is ordered, and comes when the present one ends. */
const ordered = [goesOnAgain, goesOnOnce, "RENEWONCETHENAUTODELETE"];
/** The modes in which nothing is ordered that wsctl does not know of. */
const quiet = [ends, "EXPIREAUCTION", ...ordered];

/** States in which a domain is over, and can be had back for more than a renewal costs. */
const late = ["redemptionperiod", "redemptiongrace", "pendingrestore", "pendingdelete"];
/** States in which something happens to a domain that is there. */
const busy = String.split(" ")(
  "pendingupdate pendingrenew pendingtransfer addperiod autorenewperiod renewperiod transferperiod",
);

/** How a transfer to here stands, by the words for that. */
const steps: Readonly<Record<string, Domain.TransferStep>> = {
  requested: "checks",
  initiated: "release",
  pending: "release",
  usertransfer: "release",
};
const failures = ["clientrejected", "clientcancelled", "servercancelled"];
const successes = ["clientapproved", "serverapproved"];

/** States and words for them, which are written in several ways. */
const plain = (text: string): string => pipe(String.toLowerCase(text), String.replaceAll(/[\s_]/g, ""));

const maybeMissing = Schema.optionalKey(Schema.String);

/** The day of a time such as `2027-03-01 07:46:34.0`. Times are in UTC, as the days of wsctl are. */
const Day = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}(?:[ T]|$)/)).pipe(
  Schema.decodeTo(
    Domain.CalendarDate,
    SchemaTransformation.transform({ decode: String.slice(0, 10), encode: (day) => day }),
  ),
);
const maybeDay = Schema.optionalKey(Day);

const Details = Schema.Struct({
  paiduntildate: maybeDay,
  registrationexpirationdate: maybeDay,
  renewalmode: maybeMissing,
  transferlock: maybeMissing,
  ownercontact: maybeMissing,
  admincontact: maybeMissing,
  techcontact: maybeMissing,
  billingcontact: maybeMissing,
  ownerchangestatus: maybeMissing,
});
const Course = Schema.Struct({
  transferstatus: maybeMissing,
  registrar: maybeMissing,
  requesteddate: maybeDay,
  requestdate: maybeDay,
});
const Loss = Schema.Struct({ domain: Schema.String, status: maybeMissing, deleteddate: maybeDay });
const Code = Schema.Struct({ auth: Schema.RedactedFromValue(Schema.NonEmptyString) });
const Created = Schema.Struct({ contact: Schema.NonEmptyString });
const Contact = Schema.Struct({
  firstname: maybeMissing,
  lastname: maybeMissing,
  organization: maybeMissing,
  city: maybeMissing,
  state: maybeMissing,
  zip: maybeMissing,
  country: maybeMissing,
  phone: maybeMissing,
  email: maybeMissing,
  verified: maybeMissing,
  verificationrequested: maybeMissing,
});
const Change = Schema.Struct({ status: Schema.String, expiredate: maybeMissing });
const Fee = Schema.Struct({
  "x-fee-domain": Schema.String,
  "x-fee-class": maybeMissing,
  "x-fee-amount": maybeMissing,
  "x-fee-currency": maybeMissing,
});
const Tag = Schema.Struct({ idnlanguagetag: Schema.String, description: maybeMissing });
const Entry = Schema.Struct({ "rr#": Schema.String, locked: maybeMissing });
const WebForward = Schema.Struct({ source: Schema.String, target: maybeMissing, type: Schema.String });
const Server = Schema.Struct({ nameserver: Schema.String });
const MailForward = Schema.Struct({ from: Schema.String, to: Schema.String });
const Owned = Schema.Struct({ domain: Schema.String, domainregistrationexpirationdate: maybeMissing });
const Counted = Schema.Struct({ total: Schema.optionalKey(Schema.FiniteFromString) });
const Price = Schema.Struct({
  zone: Schema.String,
  periodtype: maybeMissing,
  currency: Schema.String,
  setup: maybeMissing,
  annual: maybeMissing,
  transfer: maybeMissing,
  restore: maybeMissing,
  active: maybeMissing,
});

const costOf = (amount = "", currency = ""): Registrar.Cost | null =>
  pipe(
    Option.all({
      amount: BigDecimal.fromString(amount),
      currency: Schema.decodeOption(Domain.CurrencyCode)(currency),
    }),
    Option.getOrNull,
  );

const sum = (cost: Registrar.Cost | null, other: Registrar.Cost | null): Registrar.Cost | null =>
  cost === null || other === null ? cost : { ...cost, amount: BigDecimal.sum(cost.amount, other.amount) };

/** Says which price is accepted. CentralNic refuses an order if it wants another, or if none is said for a premium name. */
const priceOf = (premium: Registrar.Cost | null, years = 1): Effect.Effect<Parameters, Failure.ModuleError> =>
  Predicate.isNull(premium)
    ? Effect.succeed({})
    : years > 1
      ? Failure.refused("CentralNic tells the price of a premium name for one year, and no more are ordered at once.")
      : Effect.succeed({ "X-FEE-AMOUNT": BigDecimal.format(premium.amount), "X-FEE-CURRENCY": premium.currency });

/** What CentralNic calls the roles of contacts. */
const roleNames = {
  registrant: "OWNERCONTACT0",
  admin: "ADMINCONTACT0",
  tech: "TECHCONTACT0",
  billing: "BILLINGCONTACT0",
} as const satisfies Record<Registrar.Role, string>;
type Handles = Readonly<Record<(typeof roleNames)[Registrar.Role], string>>;

const contactIn = (registrant: Registrar.Contacts["registrant"]): Parameters => {
  const contact = Registrar.contactOf(registrant);
  return Record.filter(
    {
      FIRSTNAME: contact.givenName,
      LASTNAME: contact.familyName,
      ORGANIZATION: contact.organization,
      STREET0: contact.street,
      STREET1: contact.streetMore,
      CITY: contact.city,
      STATE: contact.state,
      ZIP: contact.postcode,
      COUNTRY: contact.country,
      PHONE: contact.phone,
      EMAIL: contact.email,
    },
    String.isNonEmpty,
  );
};

/** Whether a contact is somebody else, and not the same with another address. */
const isAnother = (registrant: Registrar.Contacts["registrant"], recorded: typeof Contact.Type): boolean => {
  const { familyName, givenName, organization } = Registrar.contactOf(registrant);
  return (
    givenName !== (recorded.firstname ?? "") ||
    familyName !== (recorded.lastname ?? "") ||
    organization !== (recorded.organization ?? "")
  );
};

const english = new Intl.DisplayNames("en", { type: "language" });

const warn = (name: Domain.HostName) => (error: Failure.ModuleError) =>
  Effect.logWarning(`CentralNic: ${name}: ${error.detail}`);

/** What is refused because there is nothing to tell of is none. */
const ifThere = <A>(
  asked: Effect.Effect<Option.Option<A>, Failure.ModuleError>,
): Effect.Effect<Option.Option<A>, Failure.ModuleError> =>
  Effect.catchIf(asked, Failure.isRefusal, () => Effect.succeedNone);

/** A record that leads on to the web, by what CentralNic calls it. */
const webKinds: Readonly<Record<string, "Redirect" | "Frame">> = { RD: "Redirect", MRD: "Frame" };

const webForwardOf = (record: Registrar.ZoneRecord) =>
  record._tag === "Redirect"
    ? record.isPermanent
      ? Effect.succeedSome({ type: "RD", url: record.url.href })
      : Failure.unsupported("CentralNic can only lead on to a website for good.")
    : record._tag === "Frame"
      ? Effect.succeedSome({ type: "MRD", url: record.url.href })
      : Effect.succeedNone;

/**
 * What is told beside the contacts. The registry of the Netherlands shows who an organization is, and hides a person. The
 * operator may say more of what somebody there is.
 */
const toldBeside = (
  name: Domain.HostName,
  answers: Registrar.Answers,
  { registrant }: Registrar.Contacts,
): Parameters => ({
  ...(isBelow(name, ["nl"]) ? { "X-NL-LEGALFORM": registrant.organization === "" ? "PERSOON" : "ANDERS" } : {}),
  ...answersFor(name, answers),
});

/** Whether a record is there as it is wanted. What leads on to the web has no time of its own. */
const isSame = (wanted: Registrar.ZoneRecord, present: Registrar.ZoneRecord): boolean =>
  wanted._tag === "Redirect" || wanted._tag === "Frame"
    ? Registrar.isAlike(wanted, present)
    : Equal.equals(wanted, present);

/** The whole name of a host of a domain. */
const wholeOf = (domain: Domain.HostName, host: string): string => (host === "@" ? domain : `${host}.${domain}`);

/** Something that the zone of a domain has, and what is told to delete it. */
interface Present {
  readonly record: Registrar.ZoneRecord;
  readonly line: string;
  readonly isForward: boolean;
}

const connect = (http: Http.Http["Service"], settings: typeof Settings.Type, free: Ref.Ref<number>) => {
  const service = settings.sandbox ? "api-ote.rrpproxy.net" : "api.rrpproxy.net";
  const own = plain(pipe(String.split(":")(settings.account), Array.headNonEmpty));

  /** Waits until the next command may be sent. */
  const turn = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const wait = yield* Ref.modify(free, (from) => {
      const begin = Math.max(now, from);
      return [begin - now, begin + pause];
    });
    if (wait > 0) yield* Effect.sleep(wait);
  });

  const run = Effect.fn("CentralNic.run")(function* (command: string, parameters: Parameters) {
    yield* turn;
    const answer = yield* Http.exchange(
      http.verifying,
      HttpClientRequest.post(`https://${service}/api/call.cgi`).pipe(
        HttpClientRequest.bodyUrlParams({
          s_login: settings.account,
          s_pw: settings.password,
          s_command: written(command, parameters),
        }),
      ),
    );
    const told = yield* Option.match(read(answer.text), {
      onNone: () =>
        Http.isSuccess(answer)
          ? Failure.undocumented
          : Failure.unreachable(`CentralNic answers with the status ${answer.status}.`),
      onSome: Effect.succeed,
    });
    if (String.startsWith("2")(told.code)) return told;
    const detail = withoutSecrets({ ...parameters, password: settings.password })(
      told.description || `CentralNic gives no reason but the code ${told.code}.`,
    );
    // These pass: it is too busy, or has locked the account for some minutes.
    return yield* String.startsWith("4")(told.code) || told.code === "520" || told.code === "521"
      ? Failure.unreachable(detail)
      : Failure.refused(detail);
  });

  /** Runs a command and reads what its answer says of one thing. */
  const ask = <S extends Schema.ConstraintDecoder<unknown>>(command: string, parameters: Parameters, schema: S) =>
    Effect.flatMap(run(command, parameters), one(schema));

  /** Runs a command and reads what its answer says of several things. */
  const list = <S extends Schema.ConstraintDecoder<unknown>>(
    command: string,
    parameters: Parameters,
    property: string,
    schema: S,
  ) => Effect.flatMap(run(command, parameters), several(property, schema));

  /** The same of a list that is of use as a whole only. */
  const whole = <S extends Schema.ConstraintDecoder<unknown>>(
    command: string,
    parameters: Parameters,
    property: string,
    schema: S,
  ) =>
    Effect.gen(function* () {
      const told = yield* run(command, { ...parameters, FIRST: 0, LIMIT: mostEntries });
      const { total = 0 } = yield* one(Counted)(told);
      const entries = yield* several(property, schema)(told);
      return entries.length < total ? yield* Failure.undocumented : entries;
    });

  const modify = (name: Domain.HostName, parameters: Parameters) =>
    Effect.asVoid(run("ModifyDomain", { ...parameters, DOMAIN: name }));

  const details = Effect.fn("CentralNic.details")(function* (name: Domain.HostName) {
    const told = yield* run("StatusDomain", { DOMAIN: name });
    const known = yield* one(Details)(told);
    const states = Array.map([...all("status")(told), ...all("rgpstatus")(told)], plain);
    // Registries add a year by themselves that is not paid, so the day of the registry says less.
    const paidUntil = known.paiduntildate ?? known.registrationexpirationdate ?? null;
    const mode = String.toUpperCase(known.renewalmode ?? "");
    const isPending = Array.contains(states, "pendingcreate");
    const isLate = Array.some(states, (state) => Array.contains(late, state));
    // Registries have words of their own for a domain that is there. Those for one that comes or goes are these.
    const isUnknown = Array.some(
      states,
      (state) =>
        /^pending|(?:period|grace)$/.test(state) && !Array.contains(["pendingcreate", ...late, ...busy], state),
    );
    if (isUnknown) return yield* Failure.undocumented;
    const information: Registrar.Information = isPending
      ? Registrar.beingRegistered
      : {
          status: isLate ? "expired" : "active",
          // A year that is ordered counts, or it would be ordered every day.
          expiresOn:
            paidUntil !== null && Array.contains(ordered, mode) ? Domain.Days.addYears(paidUntil, 1) : paidUntil,
          nameservers: Array.getSomes(
            Array.map(all("nameserver")(told), (server) => Schema.decodeOption(Domain.HostName)(server)),
          ),
          isLocked: known.transferlock === undefined ? null : known.transferlock === "1",
        };
    return { told, known, states, paidUntil, mode, information };
  });

  /** The transfer of a domain that was asked for last, and whether it was asked for here. */
  const transferOf = Effect.fn("CentralNic.transferOf")(function* (name: Domain.HostName) {
    const {
      registrar = "",
      requestdate,
      requesteddate,
      transferstatus,
    } = yield* ask("StatusDomainTransfer", { DOMAIN: name }, Course);
    if (transferstatus === undefined) return Option.none();
    const state = plain(transferstatus);
    // The one that is named there is the one that loses the domain.
    return Option.some({
      state,
      word: transferstatus,
      isTowardsUs: state !== "foreignpending" && plain(registrar) !== own,
      since: requesteddate ?? requestdate ?? null,
    });
  });

  /** When and how the account has lost a domain the last time. */
  const lossOf = (name: Domain.HostName) =>
    Effect.map(
      list(
        "QueryDomainHistoryList",
        { DOMAIN: name, WIDE: 1, ORDERBY: "DELETEDDATE", ORDER: "DESC", FIRST: 0, LIMIT: 1 },
        "domain",
        Loss,
      ),
      Array.findFirst(({ domain }) => String.toLowerCase(domain) === String.toLowerCase(name)),
    );

  /** What is known of a domain that the account does not have. */
  const awaited = Effect.fn("CentralNic.awaited")(function* (name: Domain.HostName) {
    const transfer = Option.getOrNull(yield* ifThere(transferOf(name)));
    const loss = Option.getOrNull(yield* ifThere(lossOf(name)));
    const step = transfer === null ? undefined : steps[transfer.state];
    if (transfer !== null && step !== undefined && transfer.isTowardsUs) {
      return Option.some(Registrar.waitingFor(step, transfer.since));
    }
    if (loss !== null && Array.contains(late, plain(loss.status ?? ""))) {
      // Nothing brings a domain back that is only waiting to be deleted.
      const isOver = plain(loss.status ?? "") === "pendingdelete";
      return Option.some<Registrar.Information>({ ...Registrar.onItsWay, status: isOver ? "cancelled" : "expired" });
    }
    if (transfer === null) return Option.map(Option.fromNullOr(loss), () => gone);
    const { isTowardsUs, since, state, word } = transfer;
    const isLostSince = loss?.deleteddate !== undefined && (since === null || loss.deleteddate >= since);
    if (isTowardsUs && isLostSince) return Option.some(gone);
    if (isTowardsUs && Array.contains(failures, state)) return Option.some(Registrar.didNotCome(word));
    if (!isTowardsUs && Array.contains(successes, state)) {
      return Option.some<Registrar.Information>({ ...Registrar.onItsWay, status: "transferred_away" });
    }
    // It was approved and is about to come.
    if (isTowardsUs && Array.contains(successes, state)) return Option.some(Registrar.onItsWay);
    return yield* isTowardsUs
      ? Failure.unreachable(`CentralNic says of the transfer of the domain: ${word}`)
      : Effect.succeed(Option.map(Option.fromNullOr(loss), () => gone));
  });

  const find = (name: Domain.HostName) =>
    Registrar.findOrAwait(Effect.map(details(name), Struct.get("information")), awaited(name));

  const setMode = (name: Domain.HostName, mode: string) =>
    Effect.asVoid(run("SetDomainRenewalMode", { DOMAIN: name, RENEWALMODE: mode }));

  const contactAt = (handle: string) =>
    Effect.flatMap(run("StatusContact", { CONTACT: handle }), (told) =>
      Effect.map(one(Contact)(told), (contact) => ({ contact, streets: all("street")(told) })),
    );

  /** The handles of contacts. Somebody who is known there already keeps the one that they have. */
  const handlesOf = Effect.fn("CentralNic.handlesOf")(function* (name: Domain.HostName, contacts: Registrar.Contacts) {
    const entries = {
      registrant: contactIn(contacts.registrant),
      admin: contactIn(contacts.admin),
      // The registry of Spain wants to know the number of everyone, and the one who looks after the domain has told it.
      tech: contactIn(isBelow(name, ["es"]) ? contacts.admin : contacts.tech),
      billing: contactIn(isBelow(name, ["es"]) ? contacts.admin : contacts.billing),
    };
    const made = HashMap.fromIterable(
      yield* Effect.forEach(Array.dedupe(Record.values(entries)), (entry) =>
        Effect.map(ask("AddContact", entry, Created), ({ contact }) => [entry, contact] as const),
      ),
    );
    const handle = (role: Registrar.Role) =>
      Option.match(HashMap.get(made, entries[role]), { onNone: () => Failure.undocumented, onSome: Effect.succeed });
    return yield* Effect.all({
      [roleNames.registrant]: handle("registrant"),
      [roleNames.admin]: handle("admin"),
      [roleNames.tech]: handle("tech"),
      [roleNames.billing]: handle("billing"),
    });
  });

  /** Makes a zone for a domain, unless there is one. */
  const provideZone = Effect.fn("CentralNic.provideZone")(function* (name: Domain.HostName) {
    const { code } = yield* run("CheckDNSZone", { DNSZONE: name });
    if (code === "210") yield* run("AddDNSZone", { DNSZONE: name });
  });

  /** Where a domain leads. Some registries look whether the name servers know it, so there is a zone before that. */
  const leadingTo = (name: Domain.HostName, nameservers: ReadonlyArray<Domain.HostName>) =>
    Array.isReadonlyArrayEmpty(nameservers)
      ? Effect.as(provideZone(name), numbered("NAMESERVER", ownServers))
      : Effect.succeed(numbered("NAMESERVER", nameservers));

  /** The tag for the language of a name in other letters. Registries have different ones, which are asked for. */
  const tagOf = Effect.fn("CentralNic.tagOf")(function* (
    name: Domain.HostName,
    language: Registrar.NameLanguage | null,
  ) {
    if (!/(?:^|\.)xn--/.test(name)) return undefined;
    const tags = yield* Effect.catchIf(
      list("QueryIDNTagList", { DOMAIN: name }, "idnlanguagetag", Tag),
      Failure.isRefusal,
      () => Effect.succeed([]),
    );
    if (!Array.isReadonlyArrayNonEmpty(tags)) return undefined;
    const word = language === null ? null : String.toLowerCase(english.of(language) ?? language);
    const isMeant = ({ description = "", idnlanguagetag }: typeof Tag.Type) =>
      word !== null &&
      (String.toLowerCase(idnlanguagetag) === language || String.includes(word)(String.toLowerCase(description)));
    const found = Option.orElse(Array.findFirst(tags, isMeant), () =>
      tags.length === 1 ? Array.head(tags) : Option.none(),
    );
    return yield* Option.match(found, {
      onNone: () =>
        Failure.refused(
          `The registry wants to know the language of the name, which is one of ${Array.join(
            Array.map(tags, ({ description, idnlanguagetag }) => description ?? idnlanguagetag),
            ", ",
          )}.`,
        ),
      onSome: ({ idnlanguagetag }) => Effect.succeed(idnlanguagetag),
    });
  });

  /** What some names cost for a year, if the registry wants more for them than for others. */
  const premiumsIn = (told: Told) =>
    Effect.map(several("x-fee-domain", Fee)(told), (fees) =>
      HashMap.fromIterable<string, Registrar.Cost | null>(
        Array.flatMap(fees, (fee) =>
          plain(fee["x-fee-class"] ?? "") === "premium"
            ? [[String.toLowerCase(fee["x-fee-domain"]), costOf(fee["x-fee-amount"], fee["x-fee-currency"])] as const]
            : [],
        ),
      ),
    );

  const checked = (names: ReadonlyArray<Domain.HostName>, order: "create" | "renew") =>
    run("CheckDomains", {
      ...numbered("DOMAIN", names),
      ...numbered("X-FEE-DOMAIN", names),
      ...numbered(
        "X-FEE-COMMAND",
        Array.map(names, () => order),
      ),
      ...numbered(
        "X-FEE-PERIOD",
        Array.map(names, () => "1"),
      ),
      ...numbered(
        "X-FEE-PERIODTYPE",
        Array.map(names, () => "YEAR"),
      ),
    });

  /** What leads on to the web from a host, which has a record for that. */
  const webForwardAt = Effect.fn("CentralNic.webForwardAt")(function* (domain: Domain.HostName, host: string) {
    const source = wholeOf(domain, host);
    const some = yield* list("QueryWebFwdList", { SOURCE: source, WIDE: 1 }, "source", WebForward);
    return Array.findFirst(some, (forward) => String.toLowerCase(forward.source) === source);
  });

  /** All that the zone of a domain has. */
  const zoneOf = Effect.fn("CentralNic.zoneOf")(function* (name: Domain.HostName) {
    const entries = yield* whole("QueryDNSZoneRRList", { DNSZONE: name, WIDE: 1 }, "rr#", Entry);
    const known = yield* Effect.forEach(entries, ({ locked, "rr#": line }) =>
      Effect.gen(function* () {
        const record = recordIn(name)(line);
        // Forwards have records that nobody can change. Those for the web are told of where they lead to.
        if (locked !== "1") return { line, record, isForward: false };
        if (Option.isNone(record) || record.value._tag !== "A")
          return { line, record: Option.none(), isForward: false };
        const { host, ttl } = record.value;
        const forward = yield* webForwardAt(name, host);
        return {
          line,
          record: Option.flatMap(forward, ({ target, type }) =>
            Schema.decodeUnknownOption(Registrar.ZoneRecord)({
              _tag: webKinds[type],
              host,
              ttl,
              url: target,
              isPermanent: true,
            }),
          ),
          isForward: true,
        };
      }),
    );
    return {
      present: Array.flatMap(known, ({ isForward, line, record }): ReadonlyArray<Present> =>
        Option.match(record, { onNone: () => [], onSome: (found) => [{ record: found, line, isForward }] }),
      ),
      others: Array.flatMap(known, ({ line, record }) => (Option.isNone(record) ? [line] : [])),
    };
  });

  const isServed = (name: Domain.HostName) =>
    Effect.map(
      details(name),
      ({ information: { nameservers } }) =>
        Array.isReadonlyArrayNonEmpty(nameservers) && Array.every(nameservers, isOwnServer),
    );

  const forwardsOf = (name: Domain.HostName) =>
    Effect.map(whole("QueryMailFwdList", { DNSZONE: name, WIDE: 1 }, "from", MailForward), (some) =>
      Array.getSomes(
        Array.map(some, ({ from, to }) =>
          String.endsWith(`@${name}`)(String.toLowerCase(from))
            ? Schema.decodeOption(Registrar.Forward)({ mailbox: String.slice(0, -name.length - 1)(from), target: to })
            : Option.none(),
        ),
      ),
    );

  const addressesOf = (server: string) =>
    Effect.map(run("StatusNameserver", { NAMESERVER: server }), (told) => all("ipaddress")(told));

  /** The keys of a domain as they are written there, which is also how they are deleted. */
  const keysOf = Effect.fn("CentralNic.keysOf")(function* (name: Domain.HostName) {
    const { told } = yield* details(name);
    const lines = all("dnssecdsdata")(told);
    // A domain with a key that nobody can read is signed all the same.
    if (Array.isReadonlyArrayEmpty(lines) && Array.isReadonlyArrayNonEmpty(all("dnssec")(told))) {
      return yield* Failure.undocumented;
    }
    return yield* Effect.forEach(lines, (line) => {
      const [keyTag, algorithm, digestType, ...digest] = String.split(/\s+/)(String.trim(line));
      return Schema.decodeEffect(Registrar.SigningKey)({
        keyTag: Number(keyTag),
        algorithm: Number(algorithm),
        digestType: Number(digestType),
        digest: String.toUpperCase(Array.join(digest, "")),
      }).pipe(
        Effect.map((key) => ({ key, line })),
        Effect.catchTag("SchemaError", () => Failure.undocumented),
      );
    });
  });

  /** Who has to agree to another registrant, and who the present one is. */
  const verificationOf = Effect.fn("CentralNic.verificationOf")(function* (name: Domain.HostName) {
    const { known } = yield* details(name);
    const contact = known.ownercontact === undefined ? undefined : (yield* contactAt(known.ownercontact)).contact;
    const isVerified = contact?.verified === "1" ? true : contact?.verificationrequested === "1" ? false : null;
    const isChanging = known.ownerchangestatus !== undefined && plain(known.ownerchangestatus) !== "success";
    if (!isChanging) return { email: contact?.email, isVerified, change: null };
    const { expiredate, status } = yield* ask("StatusOwnerChange", { DOMAIN: name }, Change);
    const waitsFor = waiting[plain(status)];
    if (waitsFor === undefined) return yield* Failure.undocumented;
    return {
      email: contact?.email,
      isVerified,
      change: Array.isReadonlyArrayEmpty(waitsFor)
        ? null
        : {
            until: pipe(
              Option.fromUndefinedOr(expiredate),
              Option.flatMap((time) => DateTime.make(`${String.replace(" ", "T")(String.slice(0, 19)(time))}Z`)),
              Option.getOrNull,
            ),
            waitsFor,
          },
    };
  });

  return {
    addressesOf,
    ask,
    checked,
    contactAt,
    details,
    find,
    forwardsOf,
    handlesOf,
    isServed,
    keysOf,
    leadingTo,
    list,
    lossOf,
    modify,
    premiumsIn,
    provideZone,
    run,
    setMode,
    tagOf,
    transferOf,
    verificationOf,
    whole,
    zoneOf,
  };
};

/** What is known of a domain that the account had once. */
const gone = Registrar.didNotCome("The domain is not in the account any more.");

/** Who has not agreed to another registrant yet, by how that stands. */
const waiting: Readonly<Record<string, ReadonlyArray<Registrar.Party>>> = {
  requested: ["former", "next"],
  losingapproved: ["next"],
  gainingapproved: ["former"],
  success: [],
};

/** A domain that ends later than this was not at the end of its time when it was deleted. */
const soon = 30;

export const centralnic = Registrar.make({
  settings: Settings,
  abilities: [
    "authCode",
    "contacts",
    "verification",
    "forwards",
    "idProtection",
    "hosts",
    "signing",
    "release",
    "recall",
    "removal",
    "restore",
    "inventory",
    "prices",
    "premium",
    "idn",
    "parameters",
  ],
  recordKinds: ["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "CAA", "NS", "Redirect", "Frame"],
  fields: Registrar.Attributes.askedIn(attributes),
  open: (settings) =>
    Effect.gen(function* () {
      const account = connect(yield* Http.Http, settings, yield* Ref.make(0));
      const { details, find, list, modify, run, setMode, whole, zoneOf } = account;
      return {
        isTest: settings.sandbox,
        check: Effect.fn("CentralNic.check")(function* (names) {
          const some = yield* Effect.forEach(Array.chunksOf(names, mostNames), (asked) =>
            Effect.gen(function* () {
              const told = yield* account.checked(asked, "create");
              const codes = all("domaincheck")(told);
              if (codes.length !== asked.length) return yield* Failure.undocumented;
              const registrations = yield* account.premiumsIn(told);
              const found = Array.zipWith(asked, codes, (name, code) => ({
                name,
                isAvailable: String.startsWith("210")(code),
                register: HashMap.get(registrations, name),
              }));
              const premiums = Array.filter(
                found,
                ({ isAvailable, register }) => isAvailable && Option.isSome(register),
              );
              const renewals = Array.isReadonlyArrayEmpty(premiums)
                ? HashMap.empty<string, Registrar.Cost | null>()
                : yield* Effect.flatMap(
                    account.checked(Array.map(premiums, Struct.get("name")), "renew"),
                    account.premiumsIn,
                  ).pipe(Effect.catchIf(Failure.isRefusal, () => Effect.succeed(HashMap.empty())));
              return Array.map(found, ({ isAvailable, name, register }) => ({
                name,
                isAvailable,
                premium: Option.match(register, {
                  onNone: () => null,
                  onSome: (cost) => ({
                    register: cost,
                    renew: Option.getOrNull(HashMap.get(renewals, name)),
                  }),
                }),
              }));
            }),
          );
          return Array.flatten(some);
        }),
        register: Effect.fn("CentralNic.register")(function* ({
          contacts,
          fields,
          idProtection,
          language,
          name,
          nameservers,
          parameters,
          premium,
          years,
        }) {
          const price = yield* priceOf(premium, years);
          const told = yield* Registrar.orderOnce(
            find(name),
            Effect.gen(function* () {
              const tag = yield* account.tagOf(name, language);
              const handles = yield* account.handlesOf(name, contacts);
              const servers = yield* account.leadingTo(name, nameservers);
              return yield* run("AddDomain", {
                ...toldBeside(name, { fields, parameters }, contacts),
                ...handles,
                ...servers,
                ...price,
                ...(tag === undefined ? {} : { "X-IDN-LANGUAGE": tag }),
                ...(idProtection ? { "X-WHOISPRIVACY": 1 } : {}),
                DOMAIN: name,
                PERIOD: years,
                TRANSFERLOCK: 1,
                // Renewals are ordered by wsctl.
                RENEWALMODE: ends,
              });
            }),
          );
          const isPending = Option.exists(told, (answer) =>
            Array.contains(Array.map(all("status")(answer), plain), "pendingcreate"),
          );
          return isPending ? "pending_registration" : "active";
        }),
        transfer: Effect.fn("CentralNic.transfer")(function* ({
          authCode,
          contacts,
          fields,
          idProtection,
          name,
          nameservers,
          parameters,
        }) {
          yield* Registrar.orderOnce(
            find(name),
            Effect.gen(function* () {
              const handles = yield* account.handlesOf(name, contacts);
              return yield* run("TransferDomain", {
                ...answersToTransfer(name, { fields, parameters }),
                ...handles,
                ...numbered("NAMESERVER", nameservers),
                DOMAIN: name,
                ACTION: "REQUEST",
                AUTH: authCode ?? undefined,
                TRANSFERLOCK: 1,
                // Not every registry takes contacts and name servers now. They are left out there.
                FORCEREQUEST: 1,
              });
            }),
          );
          // A transfer can be told neither how the domain ends nor that its registrant is hidden. A domain that is there at once is
          // told now, and one that comes later has what the account sets for all.
          yield* Effect.catchIf(setMode(name, ends), Failure.isRefusal, () => Effect.void);
          if (idProtection) {
            yield* Effect.catchIf(modify(name, { "X-WHOISPRIVACY": 1 }), Failure.isRefusal, warn(name));
          }
        }),
        renew: Effect.fn("CentralNic.renew")(function* ({ expiresOn, name, premium, years }) {
          const price = yield* priceOf(premium, years);
          const { information, mode, paidUntil, states } = yield* details(name);
          if (Registrar.isRenewed(expiresOn, information.expiresOn)) return;
          yield* Array.contains(states, "pendingrenew")
            ? Failure.unreachable("The registry is still at work on a renewal of the domain.")
            : Effect.void;
          if (isBelow(name, withoutRenewals)) {
            yield* years > 1 || Array.contains(ordered, mode)
              ? Failure.refused("Below this extension a domain is renewed when it ends, and for one year only.")
              : Effect.void;
            yield* setMode(name, goesOnOnce);
            return;
          }
          const year = paidUntil === null ? yield* Failure.undocumented : String.slice(0, 4)(paidUntil);
          if (!Array.contains(quiet, mode)) {
            yield* Effect.catchIf(setMode(name, ends), Failure.isRefusal, warn(name));
          }
          yield* run("RenewDomain", {
            ...price,
            DOMAIN: name,
            PERIOD: years,
            // It refuses a renewal from another year on, so none is made twice.
            EXPIRATION: year,
          });
        }),
        find,
        setNameservers: Effect.fn("CentralNic.setNameservers")(function* (name, nameservers) {
          yield* modify(name, yield* account.leadingTo(name, nameservers));
        }),
        setLock: (name, isLocked) => modify(name, { TRANSFERLOCK: isLocked ? 1 : 0 }),
        authCode: Effect.fn("CentralNic.authCode")(function* (name) {
          if (isBelow(name, withNewCodes)) {
            const told = yield* run("SetAuthCode", { DOMAIN: name, ACTION: "SET", TYPE: 1 });
            // The registry of Belgium mails it to the registrant.
            return isBelow(name, ["be"]) ? null : (yield* one(Code)(told)).auth;
          }
          if (isBelow(name, ["es"])) yield* modify(name, { "X-ES-REQUESTAUTHCODE": 1 });
          const { told } = yield* details(name);
          return Array.isReadonlyArrayEmpty(all("auth")(told))
            ? yield* Failure.refused("CentralNic has no code for the transfer of this domain.")
            : (yield* one(Code)(told)).auth;
        }),
        contacts: {
          get: Effect.fn("CentralNic.contacts.get")(function* (name) {
            const { known } = yield* details(name);
            const registrant = known.ownercontact;
            if (registrant === undefined) return yield* Failure.undocumented;
            // Some registries have a registrant only.
            const handles = {
              registrant,
              admin: known.admincontact ?? registrant,
              tech: known.techcontact ?? registrant,
              billing: known.billingcontact ?? registrant,
            };
            const found = HashMap.fromIterable(
              yield* Effect.forEach(Array.dedupe(Record.values(handles)), (handle) =>
                Effect.map(account.contactAt(handle), ({ contact, streets }) => {
                  const [street = "", ...streetMore] = streets;
                  return [
                    handle,
                    Registrar.recordedOf({
                      givenName: contact.firstname ?? "",
                      familyName: contact.lastname ?? "",
                      organization: contact.organization ?? "",
                      email: contact.email ?? "",
                      // An extension is no part of the number.
                      phone: String.replace(/\s*x\d*$/i, "")(contact.phone ?? ""),
                      street,
                      streetMore: Array.join(streetMore, ", "),
                      city: contact.city ?? "",
                      state: contact.state ?? "",
                      postcode: contact.zip ?? "",
                      country: contact.country ?? "",
                    }),
                  ] as const;
                }),
              ),
            );
            const at = (handle: string) =>
              Option.match(HashMap.get(found, handle), { onNone: () => Failure.undocumented, onSome: Effect.succeed });
            return yield* Effect.all({
              registrant: at(handles.registrant),
              admin: at(handles.admin),
              tech: at(handles.tech),
              billing: at(handles.billing),
            });
          }),
          set: Effect.fn("CentralNic.contacts.set")(function* (name, contacts: Registrar.Contacts, answers) {
            const { known, states } = yield* details(name);
            const handles: Handles = yield* account.handlesOf(name, contacts);
            const present = {
              OWNERCONTACT0: known.ownercontact,
              ADMINCONTACT0: known.admincontact,
              TECHCONTACT0: known.techcontact,
              BILLINGCONTACT0: known.billingcontact,
            };
            // A registry that has a registrant only refuses the others.
            const changed: Parameters = Record.filter(
              handles,
              (handle, role) => present[role] !== undefined && present[role] !== handle,
            );
            const isNewOwner =
              known.ownercontact !== undefined &&
              known.ownercontact !== handles.OWNERCONTACT0 &&
              isAnother(contacts.registrant, (yield* account.contactAt(known.ownercontact)).contact);
            const told = toldBeside(name, answers, contacts);
            yield* isNewOwner && isBelow(name, ["com.br"])
              ? Failure.unsupported("The registrant of a domain in Brazil cannot be changed through CentralNic.")
              : Effect.void;
            if (isNewOwner && isBelow(name, withTrade)) {
              // It may cost something, so it is not asked for again.
              yield* Array.contains(states, "pendingupdate") || Array.contains(states, "pendingtransfer")
                ? Failure.unreachable("The registry is still at work on a change of the domain.")
                : Effect.void;
              const isWhole = isBelow(name, ["es"]);
              yield* run("TradeDomain", {
                ...told,
                ...(isWhole ? handles : { OWNERCONTACT0: handles.OWNERCONTACT0 }),
                DOMAIN: name,
              });
              const rest = Record.filter(changed, (_, role) => role !== "OWNERCONTACT0");
              if (!isWhole && !Record.isEmptyRecord(rest)) yield* modify(name, rest);
              return;
            }
            const changes: Parameters = { ...told, ...changed };
            if (!Record.isEmptyRecord(changes)) yield* modify(name, changes);
          }),
        },
        verification: {
          get: (name) => Effect.map(account.verificationOf(name), Struct.pick(["change", "isVerified"])),
          resend: Effect.fn("CentralNic.verification.resend")(function* (name) {
            const { change, email, isVerified } = yield* account.verificationOf(name);
            if (change !== null) {
              const [party] = change.waitsFor;
              yield* run("ResendNotification", {
                TYPE: "OwnerChange",
                OBJECT: name,
                RECIPIENT: change.waitsFor.length > 1 ? "both" : party === "former" ? "losing" : "gaining",
              });
            }
            if (isVerified === false && email !== undefined) {
              yield* run("ResendNotification", { TYPE: "CONTACTVERIFICATION", OBJECT: email });
            }
          }),
        },
        records: {
          get: Effect.fn("CentralNic.records.get")(function* (name) {
            const isServed = yield* account.isServed(name);
            // There need not be a zone as long as the domain uses other name servers.
            const zone = yield* isServed ? Effect.asSome(zoneOf(name)) : ifThere(Effect.asSome(zoneOf(name)));
            return Option.match(zone, {
              onNone: () => ({ isServed, records: null, others: [] }),
              onSome: ({ others, present }) => ({
                isServed,
                records: Array.map(present, Struct.get("record")),
                others,
              }),
            });
          }),
          set: Effect.fn("CentralNic.records.set")(function* (name, records: ReadonlyArray<Registrar.ZoneRecord>) {
            const wanted = yield* Effect.forEach(Array.dedupe(records), (record) =>
              Effect.all({ record: Effect.succeed(record), line: lineOf(record), forward: webForwardOf(record) }),
            );
            yield* account.provideZone(name);
            const { present } = yield* zoneOf(name);
            const left = Array.filter(
              present,
              ({ record }) => !Array.some(wanted, (other) => isSame(other.record, record)),
            );
            const added = Array.filter(
              wanted,
              ({ record }) => !Array.some(present, (other) => isSame(record, other.record)),
            );
            // Forwards go first and come last, as their hosts can have nothing else.
            yield* Effect.forEach(
              Array.filter(left, ({ isForward }) => isForward),
              ({ record }) => run("DeleteWebFwd", { SOURCE: wholeOf(name, record.host) }),
            );
            const changes = {
              ...numbered(
                "DELRR",
                Array.flatMap(left, ({ isForward, line }) => (isForward ? [] : [line])),
              ),
              ...numbered("ADDRR", Array.getSomes(Array.map(added, Struct.get("line")))),
            };
            if (!Record.isEmptyRecord(changes)) yield* run("ModifyDNSZone", { ...changes, DNSZONE: name });
            yield* Effect.forEach(added, ({ forward, record }) =>
              Option.match(forward, {
                onNone: () => Effect.void,
                onSome: ({ type, url }) =>
                  run("AddWebFwd", { SOURCE: wholeOf(name, record.host), TARGET: url, TYPE: type, HTTPS: 1 }),
              }),
            );
          }),
        },
        forwards: {
          get: Effect.fn("CentralNic.forwards.get")(function* (name) {
            const isServed = yield* account.isServed(name);
            return { isServed, forwards: yield* account.forwardsOf(name) };
          }),
          set: Effect.fn("CentralNic.forwards.set")(function* (name, forwards: ReadonlyArray<Registrar.Forward>) {
            yield* Array.some(forwards, ({ mailbox }) => mailbox === "*")
              ? Failure.unsupported("CentralNic forwards the mail of single mailboxes only.")
              : Effect.void;
            const present = yield* account.forwardsOf(name);
            const toldOf = ({ mailbox, target }: Registrar.Forward) => ({ FROM: `${mailbox}@${name}`, TO: target });
            const added = Array.difference(forwards, present);
            yield* Effect.forEach(Array.difference(present, forwards), (forward) =>
              run("DeleteMailFwd", toldOf(forward)),
            );
            if (Array.isReadonlyArrayEmpty(added)) return;
            yield* account.provideZone(name);
            yield* Effect.forEach(added, (forward) => run("AddMailFwd", toldOf(forward)));
          }),
        },
        idProtection: (name, isOn) => modify(name, { "X-WHOISPRIVACY": isOn ? 1 : 0 }),
        hosts: {
          list: Effect.fn("CentralNic.hosts.list")(function* (name) {
            const servers = yield* whole("QueryNameserverList", { PARENTDOMAIN: name }, "nameserver", Server);
            return yield* Effect.forEach(servers, ({ nameserver: server }) =>
              Effect.flatMap(account.addressesOf(server), (addresses) =>
                Effect.catch(
                  Effect.all({
                    name: Schema.decodeEffect(Domain.HostName)(server),
                    addresses: Schema.decodeUnknownEffect(
                      Schema.NonEmptyArray(Schema.Union([Registrar.Ipv4, Registrar.Ipv6])),
                    )(addresses),
                  }),
                  () => Failure.undocumented,
                ),
              ),
            );
          }),
          put: Effect.fn("CentralNic.hosts.put")(function* (_domain, { addresses, name }) {
            const known = yield* ifThere(Effect.asSome(account.addressesOf(name)));
            const told: Parameters = { NAMESERVER: name, ...numbered("IPADDRESS", addresses) };
            yield* Option.match(known, {
              onNone: () => run("AddNameserver", told),
              onSome: () => run("ModifyNameserver", told),
            });
          }),
          remove: (_domain, host) =>
            Effect.asVoid(run("DeleteNameserver", { NAMESERVER: host })).pipe(
              // It may be gone already.
              Effect.catchIf(Failure.isRefusal, (refusal) =>
                Effect.flatMap(ifThere(Effect.asSome(account.addressesOf(host))), (known) =>
                  Option.isNone(known) ? Effect.void : Effect.fail(refusal),
                ),
              ),
            ),
        },
        signing: {
          list: (name) => Effect.map(account.keysOf(name), Array.map(Struct.get("key"))),
          add: Effect.fn("CentralNic.signing.add")(function* (name, key) {
            const known = Array.map(yield* account.keysOf(name), Struct.get("key"));
            if (Array.contains(known, key)) return;
            const { algorithm, digest, digestType, keyTag } = key;
            yield* modify(name, { ADDDNSSECDSDATA0: `${keyTag} ${algorithm} ${digestType} ${digest}` });
          }),
          remove: Effect.fn("CentralNic.signing.remove")(function* (name, key) {
            const lines = Array.filter(yield* account.keysOf(name), (known) => Array.contains([key], known.key));
            if (Array.isReadonlyArrayEmpty(lines)) return;
            yield* modify(name, numbered("DELDNSSECDSDATA", Array.map(lines, Struct.get("line"))));
          }),
        },
        release: (name, tag) => Effect.asVoid(run("PushDomain", { DOMAIN: name, TARGET: tag })),
        recall: Effect.fn("CentralNic.recall")(function* (name) {
          const transfer = yield* account.transferOf(name);
          if (Option.exists(transfer, ({ state }) => state === "clientcancelled")) return;
          yield* run("TransferDomain", { DOMAIN: name, ACTION: "CANCEL" });
        }),
        removal: (name) =>
          Effect.asVoid(run("DeleteDomain", { DOMAIN: name, ACTION: "INSTANT" })).pipe(
            // It may be deleted already.
            Effect.catchIf(Failure.isRefusal, (refusal) =>
              Effect.flatMap(find(name), ({ status }) =>
                status === "cancelled" || status === "expired" ? Effect.void : Effect.fail(refusal),
              ),
            ),
          ),
        restore: Effect.fn("CentralNic.restore")(function* (name, premium) {
          const price = yield* priceOf(premium);
          const before = yield* ifThere(Effect.asSome(details(name)));
          if (!Option.exists(before, ({ information }) => information.status === "active")) {
            const states = Option.isSome(before)
              ? before.value.states
              : Array.map(Option.toArray(yield* ifThere(account.lossOf(name))), ({ status = "" }) => plain(status));
            // One that was asked for already is not paid again.
            if (Array.contains(states, "pendingrestore")) return;
            yield* run("RestoreDomain", { ...price, DOMAIN: name });
          }
          // One that was deleted long before its end would go on for a year that nobody has ordered. One at its end gets its
          // year at once, and keeps the mode until then.
          const now = yield* ifThere(Effect.asSome(details(name)));
          const today = Domain.Days.fromMidnight(DateTime.startOf(yield* DateTime.now, "day"));
          const isEarly = Option.exists(
            now,
            ({ mode, paidUntil }) =>
              mode === goesOnAgain && paidUntil !== null && Domain.Days.daysUntil(today, paidUntil) > soon,
          );
          if (isEarly) yield* setMode(name, ends);
        }),
        inventory: Registrar.everyPage((page) =>
          Effect.gen(function* () {
            const told = yield* run("QueryDomainList", {
              WIDE: 1,
              FIRST: (page - 1) * mostEntries,
              LIMIT: mostEntries,
            });
            const { total } = yield* one(Counted)(told);
            return {
              some: pipe(
                yield* several("domain", Owned)(told),
                Array.map(({ domain, domainregistrationexpirationdate: expires }) =>
                  Option.map(Schema.decodeOption(Domain.HostName)(domain), (name) => ({
                    name,
                    expiresOn: Option.getOrNull(Schema.decodeUnknownOption(Day)(expires)),
                    // The list does not say which are locked.
                    isLocked: null,
                  })),
                ),
                Array.getSomes,
              ),
              total,
            };
          }),
        ),
        prices: Effect.map(list("QueryZoneList", {}, "zone", Price), (rows) =>
          Array.getSomes(
            Array.map(rows, ({ active = "1", annual, currency, periodtype = "", restore, setup, transfer, zone }) =>
              // Some are sold by the month as well.
              active === "0" || !/^1?\s*y/i.test(periodtype)
                ? Option.none()
                : Option.map(Schema.decodeOption(Registrar.Extension)(zone), (extension) => ({
                    extension,
                    register: sum(costOf(annual, currency), costOf(setup, currency)),
                    transfer: costOf(transfer, currency),
                    renew: costOf(annual, currency),
                    restore: costOf(restore, currency),
                  })),
            ),
          ),
        ),
      };
    }),
});
