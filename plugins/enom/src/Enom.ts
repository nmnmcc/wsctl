/**
 * Enom. All commands go to one address, as forms, which keeps the token and the
 * contacts out of it, and are answered in XML. Enom listens only to the
 * addresses that the operator has entered there.
 */
import { Domain, Failure, Http, Registrar, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  BigDecimal,
  DateTime,
  Effect,
  HashSet,
  Option,
  Order,
  pipe,
  Predicate,
  Record,
  Result,
  Schema,
  SchemaTransformation,
  String,
  Struct,
} from "effect";
import { Xml } from "effect/encoding";
import { HttpClientRequest, type UrlParams } from "effect/http";

import { attributes } from "./attributes.ts";

const Settings = Schema.Struct({
  /** The name with which the operator signs in there. */
  account: Setting.Line,
  sandbox: Setting.Flag,
  token: Setting.Secret,
});

/** How many names may be checked at once. */
const mostNames = 30;
/** How many domains are told at once. */
const mostDomains = 100;
/** How many records a domain may have. */
const mostRecords = 50;
/** For how many seconds others may remember a record. Enom tells no time, and takes none. */
const ttl = 3600;

/** Enom charges in no other currency, unless it says so. */
const usDollar = Domain.CurrencyCode.make("USD");

/** Enom writes times as its own clocks show them. */
const ownZone = "America/Los_Angeles";

/** The codes of failures at a registry that may pass. */
const passing = HashSet.make("420", "421", "520", "521", "549", "880");

/** An element of an answer. */
interface Found {
  readonly tag: string;
  readonly text: string;
  readonly attributes: Readonly<Record<string, string>>;
  readonly within: ReadonlyArray<Found>;
  /** The texts of the elements in it, by their names. */
  readonly texts: Readonly<Record<string, string>>;
}

/** All names are in lower case, because Enom does not always use the same capitals. */
const contentOf = (element: Xml.Element): Found => {
  const within = pipe(
    element.children,
    Array.filter((child): child is Xml.Element => !Predicate.isString(child)),
    Array.map(contentOf),
  );
  return {
    tag: String.toLowerCase(element.name),
    text: pipe(element.children, Array.filter(Predicate.isString), Array.join(""), String.trim),
    attributes: Record.mapKeys(element.attributes, String.toLowerCase),
    within,
    texts: Record.fromEntries(Array.map(within, ({ tag, text }) => [tag, text])),
  };
};

const read = (answer: Http.Answer) =>
  Option.match(
    Option.filter(
      Option.map(Result.getSuccess(Xml.parse(answer.text)), contentOf),
      ({ tag }) => tag === "interface-response",
    ),
    { onNone: () => Http.unreadable("XML")(answer), onSome: Effect.succeed },
  );

/** The elements that a path in an answer leads to. */
const elementsAt = (path: ReadonlyArray<string>, answer: Found): ReadonlyArray<Found> =>
  Array.reduce(path, Array.of(answer), (some: ReadonlyArray<Found>, name) =>
    Array.flatMap(some, ({ within }) => Array.filter(within, ({ tag }) => tag === name)),
  );

const elements =
  <S extends Schema.ConstraintDecoder<unknown>>(path: ReadonlyArray<string>, schema: S) =>
  (answer: Found): Effect.Effect<S["Type"], Failure.ModuleError> =>
    Effect.catch(Schema.decodeEffect(schema)(elementsAt(path, answer)), () => Failure.undocumented);

/** An element of which there is one, by the texts in it. */
const Only = <const F extends Schema.Struct.Fields>(texts: F) =>
  Schema.Tuple([Schema.Struct({ texts: Schema.Struct(texts) })]);

const Several = <const F extends Schema.Struct.Fields>(texts: F) =>
  Schema.Array(Schema.Struct({ texts: Schema.Struct(texts) }));

/** Those of several elements that make sense. */
const sound =
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  (found: ReadonlyArray<unknown>): ReadonlyArray<S["Type"]> =>
    Array.getSomes(Array.map(found, (one) => Schema.decodeUnknownOption(schema)(one)));

/** An element of which there is one, by its own text. */
const Alone = Schema.Tuple([Schema.Struct({ text: Schema.String })]);

const maybeMissing = Schema.optionalKey(Schema.String);

/** Enom has several words for yes, and everything else is no. */
const isYes = (text = ""): boolean => Array.contains(["true", "yes", "1"], String.toLowerCase(text));

/**
 * The day of a time such as `10/22/2027 6:53:00 AM`, as the registry counts
 * days, or of a day such as `10/22/2027` or `Nov 26, 2014`, which stays as it is.
 */
const dayOf = (text: string): string =>
  pipe(
    DateTime.make(`${text} UTC`),
    Option.flatMap((time): Option.Option<DateTime.DateTime> =>
      String.includes(":")(text)
        ? DateTime.makeZoned(time, { timeZone: ownZone, adjustForTimeZone: true })
        : Option.some(time),
    ),
    Option.match({ onNone: () => "", onSome: DateTime.formatIsoDateUtc }),
  );

const Day = Schema.String.check(Schema.isPattern(/\b\d{4}\b/)).pipe(
  Schema.decodeTo(
    Domain.CalendarDate,
    SchemaTransformation.transform({
      decode: dayOf,
      encode: String.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$2/$3/$1"),
    }),
  ),
);

/** How the domain itself stands. Enom keeps the records of some that are registered elsewhere, and calls them hosted. */
const states: Readonly<Record<string, Registrar.Information["status"]>> = {
  Registered: "active",
  Expired: "expired",
  // The registry gives it back for more than a renewal costs.
  RGP: "expired",
  "Extended RGP": "expired",
  Processing: "pending_registration",
};

/** How a transfer stands, by the numbers that Enom lists for that. */
const standing: Readonly<Record<Domain.TransferStep | "failed", ReadonlyArray<string>>> = {
  checks: ["10", "12", "13", "35"],
  consent: ["0", "9", "11", "28", "29"],
  release: ["14"],
  failed: ["15", "16", "17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "27", "30"],
};
const arrived = "5";
const cancelled = "27";

const Ordered = Only({ rrpcode: Schema.Literals(["200", "1300"]), orderstatus: maybeMissing });
const Looked = Only({
  name: Domain.HostName,
  rrpcode: Schema.String,
  ispremium: Schema.String,
  isplatinum: maybeMissing,
  iseap: maybeMissing,
});
const Prices = Schema.Array(
  Schema.Struct({
    texts: Schema.Struct({
      currency: maybeMissing,
      registration: maybeMissing,
      renewal: maybeMissing,
      expectedcustomersuppliedprice: maybeMissing,
    }),
  }),
);
const Details = Only({ registrationstatus: Schema.String, expiration: Schema.optionalKey(Schema.String) });
const Pending = Only({ inaccount: Schema.String, statusdesc: Schema.String, orderid: maybeMissing });
const TransferOrder = { orderid: Schema.FiniteFromString, statusid: Schema.String, statusdesc: Schema.String };
const Delegation = Only({ nsstatus: Schema.String });
const Privacy = Only({
  wppsallowed: Schema.String,
  wppsexists: Schema.String,
  wppsenabled: Schema.String,
  wppsexpdate: maybeMissing,
});
const Owned = Schema.Struct({
  texts: Schema.Struct({ sld: Schema.String, tld: Schema.String, "expiration-date": maybeMissing }),
});
const Expired = Schema.Struct({
  texts: Schema.Struct({ domainname: Domain.HostName, "expiration-date": maybeMissing }),
});
const Keys = Several({
  keytag: Schema.FiniteFromString,
  algorithm: Schema.FiniteFromString,
  digesttype: Schema.FiniteFromString,
  digest: Schema.String,
});

/** A record as Enom has it. All of them may have a priority, which means something for mail only. */
const Row = Schema.Struct({
  name: Schema.String,
  type: Schema.String,
  address: Schema.String,
  mxpref: maybeMissing,
});
type Row = typeof Row.Type;
/** The records are replaced together, so none of them may get lost in reading. */
const Rows = Schema.Array(Schema.Struct({ texts: Row }));

const Mailbox = Schema.Struct({
  texts: Schema.Struct({ alias: Schema.NonEmptyString, "forward-to": Schema.NonEmptyString, status: maybeMissing }),
});

/** Domains of a list, without those whose names make no sense. */
const holdings = (
  listed: ReadonlyArray<{ readonly name: string; readonly expires: string | undefined }>,
): ReadonlyArray<Registrar.Holding> =>
  Array.getSomes(
    Array.map(listed, ({ expires, name }) =>
      Option.map(Schema.decodeOption(Domain.HostName)(name), (known) => ({
        name: known,
        expiresOn: Option.getOrNull(Schema.decodeUnknownOption(Day)(expires)),
        // The lists do not say which are locked.
        isLocked: null,
      })),
    ),
  );

const elsewhere = Failure.refused("The domain does not use the name servers of Enom.");

const noReason = "Enom did not do it and gives no reason.";

type Parameters = Readonly<Record<string, UrlParams.Coercible>>;

const { answersOf, together } = Registrar.Attributes;

/** Several things as `HostName1`, `Address1`, `HostName2` and so on. */
const numbered = (all: ReadonlyArray<Parameters>): Parameters =>
  Record.fromEntries(
    Array.flatMap(all, (fields, index) =>
      Array.map(Record.toEntries(fields), ([field, value]) => [`${field}${index + 1}`, value] as const),
    ),
  );

/** Where a domain leads. Without any name servers it uses those of Enom. */
const leadingTo = (nameservers: ReadonlyArray<Domain.HostName>): Parameters =>
  Array.isReadonlyArrayEmpty(nameservers)
    ? { UseDNS: "default" }
    : numbered(Array.map(nameservers, (server) => ({ NS: server })));

/** What Enom calls the roles of contacts. */
const roleNames = {
  registrant: "Registrant",
  tech: "Tech",
  admin: "Admin",
  billing: "AuxBilling",
} as const satisfies Record<Registrar.Role, string>;

const contactsIn = (contacts: Registrar.Contacts): Parameters => {
  const inRole = (role: Registrar.Role) => {
    const contact = Registrar.contactOf(contacts[role]);
    return pipe(
      {
        FirstName: contact.givenName,
        LastName: contact.familyName,
        OrganizationName: contact.organization,
        Address1: contact.street,
        Address2: contact.streetMore,
        City: contact.city,
        StateProvince: contact.state,
        PostalCode: contact.postcode,
        Country: contact.country,
        Phone: contact.phone,
        EmailAddress: contact.email,
      },
      Record.filter(String.isNonEmpty),
      Record.mapKeys((field) => `${roleNames[role]}${field}`),
    );
  };
  return { ...inRole("registrant"), ...inRole("tech"), ...inRole("admin"), ...inRole("billing") };
};

/** A role without a contact of its own has that of the account. */
const recordedIn = (
  roles: ReadonlyArray<Found>,
  role: Registrar.Role,
): Effect.Effect<Registrar.RecordedContacts["registrant"], Failure.ModuleError> => {
  const own = (name: string) =>
    Array.findFirst(
      roles,
      ({ tag, texts, within }) =>
        tag === name && Array.isReadonlyArrayNonEmpty(within) && texts[`${name}contactmatch`] !== "NotCollected",
    );
  return Option.match(
    Option.orElse(own(String.toLowerCase(roleNames[role])), () => own("billing")),
    {
      onNone: () => Failure.unreachable(`Enom does not tell the contact ${roleNames[role]}.`),
      onSome: ({ tag, texts }) => {
        const of = (field: string) => texts[`${tag}${field}`] ?? "";
        return Effect.succeed(
          Registrar.recordedOf({
            givenName: of("firstname"),
            familyName: of("lastname"),
            organization: of("organizationname"),
            email: of("emailaddress"),
            phone: of("phone"),
            street: of("address1"),
            streetMore: of("address2"),
            city: of("city"),
            state: of("stateprovince"),
            postcode: of("postalcode"),
            country: of("country"),
          }),
        );
      },
    },
  );
};

/** A price. Zero stands for one that there is not. */
const costOf = (text = "", currency = ""): Registrar.Cost | null =>
  pipe(
    Option.all({
      amount: Option.filter(BigDecimal.fromString(text), BigDecimal.isPositive),
      currency: currency === "" ? Option.some(usDollar) : Schema.decodeOption(Domain.CurrencyCode)(currency),
    }),
    Option.getOrNull,
  );

/** Says which price is accepted. Enom refuses an order if it wants another, or if none is said for a premium name. */
const priceOf = (premium: Registrar.Cost | null) =>
  Predicate.isNull(premium)
    ? Effect.succeed({})
    : premium.currency === usDollar
      ? Effect.succeed({ CustomerSuppliedPrice: BigDecimal.format(premium.amount) })
      : Failure.refused(`Enom sells premium names for US dollars, not for ${premium.currency}.`);

/** For how many years something is to go on to last until a day. Days of more or less are none. */
const yearsBetween = (from: Domain.CalendarDate, until: Domain.CalendarDate): number =>
  Math.max(0, Math.ceil((Domain.Days.daysUntil(from, until) - 7) / 366));

/** A name in a list of checked ones, before what is said of it. Some answers number them. */
const isName = ({ tag }: Found): boolean => /^domain(?:name)?\d*$/.test(tag);

/** What a list says of each name, which stands between it and the next one. */
const checkedIn = (answer: Found) =>
  Array.chop(
    Array.dropWhile(answer.within, (one) => !isName(one)),
    ([first, ...others]: Array.NonEmptyReadonlyArray<Found>) => {
      const [own, rest] = Array.span(others, (one) => !isName(one));
      const said = (name: string) =>
        pipe(
          Array.flatMap(own, (one) => [one, ...one.within]),
          Array.findFirst(({ tag }) => String.replace(/\d+$/, "")(tag) === name),
          Option.match({ onNone: () => "", onSome: Struct.get("text") }),
        );
      const told = {
        name: String.toLowerCase(first.text),
        isFree: said("rrpcode") === "210" && !isYes(said("iseap")),
        isPremium: isYes(said("ispremiumname")),
      };
      return [told, rest];
    },
  );

const kinds: Readonly<Record<string, Registrar.RecordKind>> = {
  A: "A",
  AAAA: "AAAA",
  CNAME: "CNAME",
  MX: "MX",
  TXT: "TXT",
  URL: "Redirect",
  FRAME: "Frame",
};

/**
 * The name that a record leads to. A whole one ends with a dot, and a single
 * label is a host of the domain. Of anything else it is not certain which it is.
 */
const targetIn = (domain: Domain.HostName, address: string): string | undefined =>
  String.endsWith(".")(address)
    ? String.slice(0, -1)(address)
    : String.includes(".")(address)
      ? undefined
      : `${address}.${domain}`;

/** What wsctl makes of a record, if it knows its kind. */
const recordOf =
  (domain: Domain.HostName) =>
  ({ address, mxpref = "10", name, type }: Row): Option.Option<Registrar.ZoneRecord> =>
    Schema.decodeUnknownOption(Registrar.ZoneRecord)({
      _tag: kinds[type],
      host: name,
      ttl,
      address,
      target: targetIn(domain, address),
      text: address,
      url: address,
      // Enom has one way to lead on, and does not say that it is for good.
      isPermanent: false,
      priority: Number(mxpref),
    });

const lacks = (kind: string) => Failure.unsupported(`Enom cannot be told of records of the kind ${kind}.`);

const rowOf = (record: Registrar.ZoneRecord): Effect.Effect<Row, Failure.ModuleError> => {
  const row = (type: string, address: string, mail: Pick<Row, "mxpref"> = {}) =>
    Effect.succeed({ name: record.host, type, address, ...mail });
  return Registrar.ZoneRecord.match(record, {
    A: ({ address }) => row("A", address),
    AAAA: ({ address }) => row("AAAA", address),
    CNAME: ({ target }) => row("CNAME", `${target}.`),
    MX: ({ priority, target }) => row("MX", `${target}.`, { mxpref: globalThis.String(priority) }),
    TXT: ({ text }) => row("TXT", text),
    SRV: () => lacks("SRV"),
    CAA: () => lacks("CAA"),
    NS: () => lacks("NS"),
    Redirect: ({ url }) => row("URL", url.href),
    Frame: ({ url }) => row("FRAME", url.href),
  });
};

const lineOf = ({ address, name, type }: Row): string => `${name} ${type} ${address}`;

const isForMail = ({ type }: Row): boolean => type === "MX" || type === "MXE";

/** What may look after the mail of a domain, by the numbers of Enom. */
const mailServices = { nobody: "1048", forwards: "1051", records: "1054", address: "1105", mailboxes: "1114" } as const;

const inParts = (name: Domain.HostName): Parameters => {
  const [SLD, TLD] = Registrar.split(name);
  return { SLD, TLD };
};

/** Names what hides the registrant of a domain. */
const privacyOf = (name: Domain.HostName): Parameters => ({ ...inParts(name), Service: "WPPS" });

const warn = (name: Domain.HostName) => (error: Failure.ModuleError) =>
  Effect.logWarning(`Enom: ${name}: ${error.detail}`);

/** How a key is named when it is added or removed. */
const toldOf = ({ algorithm, digest, digestType, keyTag }: Registrar.SigningKey): Parameters => ({
  Alg: algorithm,
  Digest: digest,
  DigestType: digestType,
  KeyTag: keyTag,
});

const connect = (http: Http.Http["Service"], settings: typeof Settings.Type) => {
  const host = settings.sandbox ? "resellertest.enom.com" : "reseller.enom.com";

  const run = Effect.fn("Enom.run")(function* (command: string, parameters: Parameters) {
    const answer = yield* Http.exchange(
      http.verifying,
      HttpClientRequest.post(`https://${host}/interface.asp`).pipe(
        HttpClientRequest.bodyUrlParams(
          together<UrlParams.Coercible>(parameters, {
            UID: settings.account,
            PW: settings.token,
            Command: command,
            ResponseType: "XML",
          }),
        ),
      ),
    );
    const root = yield* read(answer);
    const { errcount, rrpcode = "", rrptext = "", success = "true" } = root.texts;
    if (errcount === undefined) return yield* Failure.undocumented;
    if (Number(errcount) === 0 && isYes(success)) return root;
    const errors = pipe(
      elementsAt(["errors"], root),
      Array.flatMap(({ within }) => Array.map(within, Struct.get("text"))),
      Array.filter(String.isNonEmpty),
      Array.join("; "),
    );
    const detail = errors || rrptext || noReason;
    return yield* HashSet.has(passing, rrpcode) ? Failure.unreachable(detail) : Failure.refused(detail);
  });

  /** Runs a command and reads the elements that a path in its answer leads to. */
  const ask = <S extends Schema.ConstraintDecoder<unknown>>(
    command: string,
    parameters: Parameters,
    path: ReadonlyArray<string>,
    schema: S,
  ) => Effect.flatMap(run(command, parameters), elements(path, schema));

  /** Runs a command that a registry obeys. It may fail there although Enom counts no error. */
  const order = Effect.fn("Enom.order")(function* (command: string, parameters: Parameters) {
    const root = yield* run(command, parameters);
    const { rrpcode, rrpcodesr, rrptext = "" } = root.texts;
    const code = rrpcode || rrpcodesr || "200";
    if (/^(?:2\d\d|1\d{3})$/.test(code)) return root;
    return yield* HashSet.has(passing, code)
      ? Failure.unreachable(rrptext || noReason)
      : Failure.refused(rrptext || noReason);
  });

  /** Runs a command that says in an element whether it was obeyed. */
  const orderAnd = (command: string, parameters: Parameters, path: ReadonlyArray<string>, done: string) =>
    Effect.flatMap(order(command, parameters), (root) =>
      Array.some(elementsAt(path, root), ({ text }) => String.toLowerCase(text) === done)
        ? Effect.void
        : Failure.refused(root.texts["rrptext"] || noReason),
    );

  const details = Effect.fn("Enom.details")(function* (name: Domain.HostName) {
    const root = yield* run("GetDomainInfo", inParts(name));
    const [{ texts }] = yield* elements(["getdomaininfo", "status"], Details)(root);
    if (texts.registrationstatus === "Hosted") {
      return yield* Failure.refused("Enom only keeps the records of this domain, which is registered elsewhere.");
    }
    const status = states[texts.registrationstatus];
    if (status === undefined) return yield* Failure.undocumented;
    const services = elementsAt(["getdomaininfo", "services", "entry"], root);
    return {
      status,
      expiresOn: Option.getOrNull(Schema.decodeUnknownOption(Day)(texts.expiration)),
      nameservers: pipe(
        Array.filter(services, (entry) => entry.attributes["name"] === "dnsserver"),
        Array.flatMap((entry) => elementsAt(["configuration", "dns"], entry)),
        Array.map(({ text }) => String.replace(/\.$/, "")(text)),
        sound(Domain.HostName),
      ),
    } satisfies Partial<Registrar.Information>;
  });

  /** A registration that waits for its registry, which takes its time below some extensions. */
  const registrationOf = Effect.fn("Enom.registrationOf")(function* (name: Domain.HostName) {
    const root = yield* run("GetDomainStatus", inParts(name));
    const [{ texts }] = yield* elements(["domainstatus"], Pending)(root);
    const { inaccount, orderid = "", statusdesc } = texts;
    const isLate = String.toLowerCase(root.texts["isrealtimetld"] ?? "") === "false";
    if (statusdesc === "Awaiting Registry Response") return Option.some(Registrar.beingRegistered);
    const isOrdered = inaccount === "0" && orderid !== "" && isLate;
    // Nothing may be ordered again as long as it is not certain what became of the last order.
    return inaccount === "1" || isOrdered
      ? yield* Failure.unreachable(`Enom says of the order of the domain: ${statusdesc}`)
      : Option.none();
  });

  /** The latest order to transfer a domain to the account. */
  const latestTransfer = (name: Domain.HostName) =>
    Effect.map(ask("TP_GetDetailsByDomain", inParts(name), ["transferorder"], Several(TransferOrder)), (orders) =>
      pipe(
        Array.map(orders, Struct.get("texts")),
        Array.sortWith(({ orderid }) => orderid, Order.flip(Order.Number)),
        Array.head,
      ),
    );

  /** How that order stands, unless it has brought the domain. */
  const transferOf = Effect.fn("Enom.transferOf")(function* (name: Domain.HostName) {
    const latest = yield* latestTransfer(name);
    if (Option.isNone(latest) || latest.value.statusid === arrived) return Option.none();
    const { statusdesc, statusid } = latest.value;
    const stands = Array.findFirst(["failed", "checks", "consent", "release"] as const, (how) =>
      Array.contains(standing[how], statusid),
    );
    if (Option.isNone(stands)) {
      return yield* Failure.unreachable(`Enom says of the transfer of the domain: ${statusdesc} (${statusid})`);
    }
    const how = stands.value;
    return Option.some(how === "failed" ? Registrar.didNotCome(statusdesc) : Registrar.waitingFor(how, null));
  });

  /** Not every registry has such a lock. */
  const isLocked = (name: Domain.HostName) =>
    ask("GetRegLock", inParts(name), ["reg-lock"], Alone).pipe(
      Effect.map(([{ text }]) => isYes(text)),
      Effect.catchIf(Failure.isRefusal, () => Effect.succeed(null)),
    );

  const find = (name: Domain.HostName) =>
    Registrar.findOrAwait(
      Effect.flatMap(details(name), (known) =>
        Effect.map(isLocked(name), (locked) => ({ ...known, isLocked: locked })),
      ),
      registrationOf(name).pipe(
        Effect.catchIf(Failure.isRefusal, () => Effect.succeedNone),
        Effect.filterOrElse(Option.isSome, () => transferOf(name)),
      ),
    );

  /** What one name costs. Lists say only that it is more than usual. */
  const look = Effect.fn("Enom.look")(function* (name: Domain.HostName) {
    const root = yield* run("Check", { ...inParts(name), Version: 2, IncludePrice: 1, IncludeEAP: 1 });
    const [{ texts }] = yield* elements(["domains", "domain"], Looked)(root);
    const [prices] = yield* elements(["domains", "domain", "prices"], Prices)(root);
    const { currency, expectedcustomersuppliedprice, registration, renewal } = prices?.texts ?? {};
    return {
      name,
      // In the first days of an extension names cost a fee that no order here can pay.
      isAvailable: texts.rrpcode === "210" && !isYes(texts.iseap),
      premium:
        isYes(texts.ispremium) || isYes(texts.isplatinum)
          ? {
              register: costOf(expectedcustomersuppliedprice, currency) ?? costOf(registration, currency),
              renew: costOf(renewal, currency),
            }
          : null,
    };
  });

  /** The records of a domain, and whether its name servers are those of Enom, which keeps none otherwise. */
  const zoneOf = Effect.fn("Enom.zoneOf")(function* (name: Domain.HostName) {
    const isServed = yield* isServedHere(name);
    return {
      isServed,
      rows: isServed
        ? Array.map(yield* ask("GetHosts", inParts(name), ["host"], Rows), Struct.get("texts"))
        : Array.empty<Row>(),
    };
  });

  const isServedHere = (name: Domain.HostName) =>
    Effect.map(ask("GetDNS", inParts(name), [], Delegation), ([{ texts }]) => isYes(texts.nsstatus));

  /** Has something look after the mail of a domain instead of what may do so now, and tells what does in the end. */
  const leadMail = Effect.fn("Enom.leadMail")(function* (
    name: Domain.HostName,
    wanted: string,
    instead: ReadonlyArray<string>,
  ) {
    const path = ["serviceselect", "current-svc"];
    const parameters = { ...inParts(name), Service: "EmailSet" };
    const [{ text: present }] = yield* ask("ServiceSelect", parameters, path, Alone);
    if (!Array.contains(instead, present)) return present;
    yield* orderAnd("ServiceSelect", { ...parameters, NewOptionID: wanted, Update: "True" }, path, wanted);
    return wanted;
  });

  /** All forwards, also those that are switched off. */
  const mailboxesOf = (name: Domain.HostName) =>
    Effect.map(
      ask("GetForwarding", inParts(name), ["eforward"], Schema.Array(Schema.Unknown)),
      Array.flatMap((one) => Array.map(sound(Mailbox)([one]), Struct.get("texts"))),
    );

  const forwardsOf = (name: Domain.HostName) =>
    Effect.map(mailboxesOf(name), (mailboxes) =>
      pipe(
        Array.filter(mailboxes, ({ status }) => status !== "1"),
        Array.map(({ alias, "forward-to": target }) => ({ mailbox: alias, target })),
        sound(Registrar.Forward),
      ),
    );

  const protectionOf = (name: Domain.HostName) =>
    Effect.map(ask("GetWPPSInfo", inParts(name), ["getwppsinfo"], Privacy), ([{ texts }]) => ({
      isAllowed: isYes(texts.wppsallowed),
      isBought: isYes(texts.wppsexists),
      isOn: isYes(texts.wppsenabled),
      expiresOn: Option.getOrNull(Schema.decodeUnknownOption(Day)(texts.wppsexpdate)),
    }));

  /** Hides who the registrant is. That is bought first, if it was not, for as long as the domain is there. */
  const protect = Effect.fn("Enom.protect")(function* (name: Domain.HostName) {
    const { isAllowed, isBought, isOn } = yield* protectionOf(name);
    if (isOn) return;
    yield* isAllowed ? Effect.void : Failure.refused("Below this extension Enom has no ID Protect.");
    if (!isBought) {
      const { expiresOn } = yield* details(name);
      const today = Domain.Days.fromMidnight(DateTime.startOf(yield* DateTime.now, "day"));
      const years = expiresOn === null ? 1 : Math.max(1, yearsBetween(today, expiresOn));
      yield* order("PurchaseServices", { ...privacyOf(name), NumYears: years, RenewName: 0, EmailNotify: 0 });
    }
    yield* order("EnableServices", privacyOf(name)).pipe(
      // It may be on as soon as it is bought.
      Effect.catchIf(Failure.isRefusal, (refusal) =>
        Effect.flatMap(protectionOf(name), (now) => (now.isOn ? Effect.void : Effect.fail(refusal))),
      ),
    );
  });

  /** What hides the registrant ends by itself, so it is renewed together with the domain. */
  const prolong = Effect.fn("Enom.prolong")(
    function* (name: Domain.HostName, until: Domain.CalendarDate) {
      const { expiresOn, isOn } = yield* protectionOf(name);
      const years = isOn && expiresOn !== null ? yearsBetween(expiresOn, until) : 0;
      if (years > 0) yield* order("RenewServices", { ...privacyOf(name), NumYears: years });
    },
    // The domain is worth more than what hides its registrant.
    (renewal, name) => Effect.catchIf(renewal, Failure.isRefusal, warn(name)),
  );

  /** The address of a name server below a domain. Empty if it has none, for which Enom has an error. */
  const addressOf = (server: Domain.HostName) =>
    run("CheckNSStatus", { CheckNSName: server }).pipe(
      Effect.map((root) => pipe(elementsAt(["checknsstatus"], root), Array.head)),
      Effect.map(Option.match({ onNone: () => "", onSome: ({ texts }) => texts["ipaddress"] ?? "" })),
      Effect.catchIf(Failure.isRefusal, () => Effect.succeed("")),
    );

  return {
    run,
    ask,
    order,
    orderAnd,
    details,
    latestTransfer,
    find,
    look,
    isServedHere,
    zoneOf,
    leadMail,
    mailboxesOf,
    forwardsOf,
    protectionOf,
    protect,
    prolong,
    addressOf,
  };
};

const done = ["registernameserver", "nssuccess"];

export const enom = Registrar.make({
  settings: Settings,
  abilities: [
    "authCode",
    "contacts",
    "forwards",
    "idProtection",
    "hosts",
    "signing",
    "recall",
    "inventory",
    "balance",
    "premium",
    "parameters",
  ],
  recordKinds: ["A", "AAAA", "CNAME", "MX", "TXT", "Redirect", "Frame"],
  fields: Registrar.Attributes.askedIn(attributes),
  // Enom agrees in the name of both sides.
  onNewRegistrant: { asks: [], lock: { days: 60, canBeRefused: true } },
  open: (settings) =>
    Effect.map(Http.Http, (http) => {
      const account = connect(http, settings);
      const { addressOf, ask, details, find, forwardsOf, order, orderAnd, run, zoneOf } = account;
      return {
        isTest: settings.sandbox,
        check: Effect.fn("Enom.check")(function* (names) {
          if (names.length === 1) return yield* Effect.forEach(names, account.look);
          const answers = yield* Effect.forEach(Array.chunksOf(names, mostNames), (some) =>
            run("Check", { DomainList: Array.join(some, ",") }),
          );
          const checked = Array.flatMap(answers, checkedIn);
          return yield* Effect.forEach(names, (name) => {
            const found = Array.findFirst(checked, (one) => one.name === name);
            const isFree = Option.exists(found, Struct.get("isFree"));
            return isFree && Option.exists(found, Struct.get("isPremium"))
              ? account.look(name)
              : Effect.succeed({ name, isAvailable: isFree, premium: null });
          });
        }),
        register: Effect.fn("Enom.register")(function* ({
          contacts,
          fields,
          idProtection,
          name,
          nameservers,
          parameters,
          premium,
          years,
        }) {
          if (/(?:^|\.)xn--/.test(name)) {
            return yield* Failure.unsupported("Enom wants to know the language of such a name, and does not tell how.");
          }
          const price = yield* priceOf(premium);
          if (premium !== null && years > 1) {
            return yield* Failure.refused("Enom registers a premium name for one year and no more.");
          }
          const ordered = yield* Registrar.orderOnce(
            find(name),
            Effect.flatMap(
              order(
                "Purchase",
                together<UrlParams.Coercible>(answersOf(attributes, name, { fields, parameters }), {
                  ...inParts(name),
                  NumYears: years,
                  ...leadingTo(nameservers),
                  // Zero locks it.
                  UnLockRegistrar: 0,
                  // Renewals are ordered by wsctl.
                  RenewName: 0,
                  // An order that the registry does not take now is to fail, and not to wait for a better day.
                  AllowQueuing: 0,
                  QueueOrder: 0,
                  IgnoreNSFail: "No",
                  UseCreditCard: "no",
                  EmailNotify: 0,
                  ...price,
                  ...contactsIn(contacts),
                }),
              ),
              elements([], Ordered),
            ),
          );
          const isLater = Option.exists(
            ordered,
            ([{ texts }]) => texts.rrpcode === "1300" || /pending/i.test(texts.orderstatus ?? ""),
          );
          if (isLater) return "pending_registration";
          // The domain is registered and paid for, whatever becomes of this.
          if (idProtection) yield* Effect.catchIf(account.protect(name), Failure.isRefusal, warn(name));
          return "active";
        }),
        // A transfer gives one year, whatever was ordered, and the domain keeps its name servers.
        transfer: Effect.fn("Enom.transfer")(function* ({
          authCode,
          contacts,
          fields,
          idProtection,
          name,
          parameters,
        }) {
          const answers = answersOf(attributes, name, { fields, parameters });
          const [SLD1, TLD1] = Registrar.split(name);
          yield* Registrar.orderOnce(
            find(name),
            order(
              "TP_CreateOrder",
              together<UrlParams.Coercible>(answers, {
                OrderType: "Autoverification",
                DomainCount: 1,
                SLD1,
                TLD1,
                AuthInfo1: authCode ?? undefined,
                PreConfig: 0,
                Lock: 1,
                Renew: 0,
                UseCreditCard: "no",
                IncludeIDP: idProtection ? 1 : 0,
                // The contacts stay as they are, unless the registry has to be told more than them.
                ...(Record.isEmptyReadonlyRecord(answers)
                  ? { UseContacts: 1 }
                  : { UseContacts: 0, ...contactsIn(contacts) }),
              }),
            ).pipe(
              Effect.flatMap(
                elements(
                  ["transferorder", "transferorderdetail"],
                  Only({ statusid: Schema.String, statusdesc: Schema.String }),
                ),
              ),
              Effect.flatMap(([{ texts }]) =>
                Array.contains(standing.failed, texts.statusid) ? Failure.refused(texts.statusdesc) : Effect.void,
              ),
            ),
          );
        }),
        renew: Effect.fn("Enom.renew")(function* ({ expiresOn, name, premium, years }) {
          const known = yield* details(name);
          if (Registrar.isRenewed(expiresOn, known.expiresOn)) return;
          const price = yield* priceOf(premium);
          const isExpired = known.status === "expired";
          yield* isExpired && premium !== null
            ? Failure.refused("Enom cannot be told at which price an expired premium name is renewed.")
            : Effect.void;
          // A renewal is not repeated once it was done, so this comes first. Repeated, it finds that it was done.
          yield* account.prolong(name, Domain.Days.addYears(expiresOn, years));
          yield* isExpired
            ? orderAnd(
                "UpdateExpiredDomains",
                { DomainName: name, NumYears: years },
                ["reactivatedomainname", "status"],
                "true",
              )
            : order("Extend", { ...inParts(name), NumYears: years, ...price });
        }),
        find,
        setNameservers: (name, nameservers) =>
          Effect.asVoid(order("ModifyNS", { ...inParts(name), ...leadingTo(nameservers) })),
        setLock: (name, isLocked) =>
          Effect.asVoid(order("SetRegLock", { ...inParts(name), UnlockRegistrar: isLocked ? 0 : 1 })),
        // Enom mails it.
        authCode: (name) =>
          Effect.as(order("SynchAuthInfo", { ...inParts(name), EmailEPP: "True", RunSynchAutoInfo: "True" }), null),
        contacts: {
          get: Effect.fn("Enom.contacts.get")(function* (name) {
            const root = yield* run("GetContacts", inParts(name));
            const roles = Array.flatMap(elementsAt(["getcontacts"], root), Struct.get("within"));
            return yield* Effect.all({
              registrant: recordedIn(roles, "registrant"),
              admin: recordedIn(roles, "admin"),
              tech: recordedIn(roles, "tech"),
              billing: recordedIn(roles, "billing"),
            });
          }),
          set: (name, contacts: Registrar.Contacts, answers, refusesLock) =>
            Effect.asVoid(
              order("Contacts", {
                ...Registrar.Attributes.answersOf(attributes, name, answers),
                ...inParts(name),
                ...contactsIn(contacts),
                ...(refusesLock ? { IRTPOptOut: "True" } : {}),
              }),
            ),
        },
        records: {
          get: (name) =>
            Effect.map(zoneOf(name), ({ isServed, rows }) => ({
              isServed,
              records: isServed ? Array.getSomes(Array.map(rows, recordOf(name))) : null,
              others: pipe(
                Array.filter(rows, (row) => Option.isNone(recordOf(name)(row))),
                Array.map(lineOf),
              ),
            })),
          set: Effect.fn("Enom.records.set")(function* (name, records: ReadonlyArray<Registrar.ZoneRecord>) {
            const wanted = Array.dedupe(yield* Effect.forEach(records, rowOf));
            const { isServed, rows } = yield* zoneOf(name);
            yield* isServed ? Effect.void : elsewhere;
            const present = yield* Effect.forEach(Array.getSomes(Array.map(rows, recordOf(name))), rowOf);
            if (!Registrar.haveSame(wanted, present)) {
              const all = [...wanted, ...Array.filter(rows, (row) => Option.isNone(recordOf(name)(row)))];
              // Enom deletes what is there first, and does not say what it makes of more.
              yield* all.length > mostRecords
                ? Failure.refused(`Enom takes no more than ${mostRecords} records for a domain.`)
                : Effect.void;
              yield* order("SetHosts", {
                ...inParts(name),
                ...numbered(
                  Array.map(all, (row) => ({
                    HostName: row.name,
                    RecordType: row.type,
                    Address: row.address,
                    MXPref: isForMail(row) ? row.mxpref : undefined,
                  })),
                ),
              });
            }
            if (!Array.some(wanted, isForMail)) return;
            // Mail goes where the records say only if nothing else looks after it, which new ones put an end to.
            const { address, forwards, mailboxes, nobody, records: own } = mailServices;
            const isMailNew = Array.some(Array.difference(wanted, present), isForMail);
            yield* account.leadMail(name, own, isMailNew ? [nobody, forwards, address, mailboxes] : [nobody]);
          }),
        },
        forwards: {
          get: Effect.fn("Enom.forwards.get")(function* (name) {
            const isServed = yield* account.isServedHere(name);
            return { isServed, forwards: isServed ? yield* forwardsOf(name) : null };
          }),
          set: Effect.fn("Enom.forwards.set")(function* (name, forwards: ReadonlyArray<Registrar.Forward>) {
            yield* Array.some(forwards, ({ mailbox }) => mailbox === "*")
              ? Failure.unsupported("Enom forwards the mail of single mailboxes only.")
              : Effect.void;
            const { isServed, rows } = yield* zoneOf(name);
            if (Array.isReadonlyArrayEmpty(forwards)) {
              // Each is deleted for itself, as Enom takes no empty list.
              const present = isServed ? yield* account.mailboxesOf(name) : [];
              yield* Effect.forEach(present, ({ alias, "forward-to": target }) =>
                order("SetPOPForwarding", {
                  ...inParts(name),
                  UserName: alias,
                  EMail: name,
                  ForwardTo: target,
                  Enable: 0,
                }),
              );
              return;
            }
            yield* isServed ? Effect.void : elsewhere;
            yield* Array.some(rows, isForMail)
              ? Failure.refused(
                  "The mail of the domain goes where its MX records say. Enom can only forward it if there are none.",
                )
              : Effect.void;
            const { address, forwards: forwarding, mailboxes, nobody, records } = mailServices;
            const present = yield* forwardsOf(name);
            const service = yield* account.leadMail(name, forwarding, [nobody, records, address]);
            yield* Array.contains([forwarding, mailboxes], service)
              ? Effect.void
              : Failure.refused("Another service of Enom looks after the mail of the domain.");
            if (Registrar.haveSame(forwards, present)) return;
            yield* orderAnd(
              "Forwarding",
              {
                ...inParts(name),
                ...numbered(Array.map(forwards, ({ mailbox, target }) => ({ Address: mailbox, ForwardTo: target }))),
              },
              ["mailcount"],
              `${forwards.length}`,
            );
          }),
        },
        idProtection: Effect.fn("Enom.idProtection")(function* (name, isOn) {
          if (isOn) yield* account.protect(name);
          else if ((yield* account.protectionOf(name)).isOn) yield* order("DisableServices", privacyOf(name));
        }),
        hosts: {
          list: () => Effect.succeed(null),
          put: Effect.fn("Enom.hosts.put")(function* (_domain, { addresses, name }) {
            const [first, ...others] = addresses;
            const IP =
              Schema.is(Registrar.Ipv4)(first) && Array.isReadonlyArrayEmpty(others)
                ? first
                : yield* Failure.unsupported(
                    "A name server has exactly one address at Enom, and that is an IPv4 address.",
                  );
            const known = yield* addressOf(name);
            if (known === IP) return;
            yield* known === ""
              ? orderAnd("RegisterNameServer", { Add: "true", NSName: name, IP }, done, "1")
              : orderAnd("UpdateNameServer", { NS: name, OldIP: known, NewIP: IP }, done, "1");
          }),
          remove: (domain, host) =>
            orderAnd("DeleteNameServer", { NS: host }, done, "1").pipe(
              // It may be gone already. The domain is asked for as well, as without it there is no name server either.
              Effect.catchIf(Failure.isRefusal, (refusal) =>
                details(domain).pipe(
                  Effect.andThen(addressOf(host)),
                  Effect.flatMap((known) => (known === "" ? Effect.void : Effect.fail(refusal))),
                ),
              ),
            ),
        },
        signing: {
          // None is left out: a domain with a key that nobody can read is signed all the same.
          list: (name) =>
            ask("GetDnsSec", inParts(name), ["dnssecdata", "keydata"], Keys).pipe(
              Effect.map(
                Array.map(({ texts }) => ({
                  keyTag: texts.keytag,
                  algorithm: texts.algorithm,
                  digestType: texts.digesttype,
                  digest: String.toUpperCase(texts.digest),
                })),
              ),
              Effect.flatMap(Schema.decodeEffect(Schema.Array(Registrar.SigningKey))),
              Effect.catchTag("SchemaError", () => Failure.undocumented),
            ),
          add: (name, key) => Effect.asVoid(order("AddDnsSec", { ...inParts(name), ...toldOf(key) })),
          remove: (name, key) => Effect.asVoid(order("DeleteDnsSec", { ...inParts(name), ...toldOf(key) })),
        },
        recall: Effect.fn("Enom.recall")(function* (name) {
          const { orderid, statusid } = yield* Effect.flatMap(
            account.latestTransfer(name),
            Option.match({
              onNone: () => Failure.refused("The domain is not on its way to the account."),
              onSome: Effect.succeed,
            }),
          );
          if (statusid !== cancelled) yield* order("TP_CancelOrder", { TransferOrderID: orderid });
        }),
        inventory: Effect.gen(function* () {
          const current = yield* Registrar.everyPage((page) =>
            Effect.gen(function* () {
              const root = yield* run("GetDomains", {
                Tab: "IOwn",
                Display: mostDomains,
                Start: (page - 1) * mostDomains + 1,
              });
              const [list] = yield* elements(["getdomains"], Only({ totaldomaincount: Schema.FiniteFromString }))(root);
              return {
                some: pipe(
                  sound(Owned)(elementsAt(["getdomains", "domain-list", "domain"], root)),
                  Array.map(({ texts }) => ({ name: `${texts.sld}.${texts.tld}`, expires: texts["expiration-date"] })),
                  holdings,
                ),
                total: list.texts.totaldomaincount,
              };
            }),
          );
          // Enom has a list of its own for those that were not renewed in time.
          const late = elementsAt(["domaindetail"], yield* run("GetExpiredDomains", {}));
          const expired = Array.map(sound(Expired)(late), ({ texts }) => ({
            name: texts.domainname,
            expires: texts["expiration-date"],
          }));
          return Array.dedupeWith([...current, ...holdings(expired)], (one, other) => one.name === other.name);
        }),
        balance: Effect.flatMap(ask("GetBalance", {}, ["availablebalance"], Alone), ([{ text }]) =>
          // Thousands stand there with a comma between them.
          Option.match(BigDecimal.fromString(String.replaceAll(",", "")(text)), {
            onNone: () => Failure.undocumented,
            onSome: (amount) => Effect.succeed({ amount, currency: usDollar }),
          }),
        ),
      };
    }),
});
