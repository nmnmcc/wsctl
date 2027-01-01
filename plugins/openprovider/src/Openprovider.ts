/**
 * Openprovider, by its REST API. Every request but the one that signs in
 * carries a token, which serves for two days. Whether something was done is
 * told by the code of the answer, whatever its status.
 *
 * Domains have a number, by which they are changed, and the people of a domain
 * are customers with a handle (`contacts.ts`). Openprovider renews whatever is
 * not told otherwise, so every order and every change switches that off:
 * renewals are ordered by wsctl, and paid once.
 */
import { Domain, Failure, Http, Registrar, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  BigDecimal,
  Cache,
  DateTime,
  Duration,
  Effect,
  Equal,
  Exit,
  HashSet,
  Option,
  pipe,
  Record,
  Redacted,
  Ref,
  Result,
  Schema,
  Stream,
  String,
} from "effect";
import { HttpClientRequest, type HttpMethod, type UrlParams } from "effect/http";

import { attributes, changeable } from "./attributes.ts";
import {
  Customer,
  customerOf,
  Flag,
  isOne,
  isTold,
  isYes,
  maybe,
  ofDomain,
  personOf,
  type Wanted,
  wantedFor,
} from "./contacts.ts";

const Settings = Schema.Struct({
  username: Setting.Line,
  sandbox: Setting.Flag,
  password: Setting.Secret,
});

/** How long a token is used. It serves for an hour more. */
const tokenLife = Duration.hours(47);
/** How many names are checked at once. More are refused. */
const mostNames = 15;
/** How many things a list tells of at once. */
const pageSize = 500;
/** The times for which others may remember a record, in seconds. Any other becomes a day. */
const lifetimes = [900, 3600, 10_800, 21_600, 43_200, 86_400] as const;
const day = 86_400;
/** The name servers of Openprovider itself. */
const ownServers = "dns-openprovider";
/** The time in which Openprovider tells everything. */
const ownZone = "Europe/Amsterdam";

/** The code of an answer to a token that does not serve anymore, as to a wrong password. */
const unauthorized = 196;
/** All is as it shall be already, which only a change may be told. An order has to be done. */
const unchanged = HashSet.make(1, 18);
/** There is nothing to tell. */
const nothing = HashSet.make(98, 99);
/** Failures that pass: a registry or the API is being worked on, or was asked too much. */
const passing = HashSet.make(10, 17, 50, 340, 3006, 4005, 4007);
/** The registry mails the code to the registrant. */
const mailed = 393;
/** There is no zone. */
const noZone = HashSet.make(800, 872);

/** A number that may be written as text. */
const Whole = Schema.Union([Schema.Int, Schema.FiniteFromString.check(Schema.isInt())]);

const Text = maybe(Schema.String);

const Envelope = Schema.Struct({ code: Schema.Int, desc: Text, data: Schema.optionalKey(Schema.Unknown) });
type Envelope = typeof Envelope.Type;
const Login = Schema.Struct({ token: Schema.RedactedFromValue(Schema.NonEmptyString) });
const List = Schema.Struct({ results: maybe(Schema.Array(Schema.Unknown)), total: maybe(Schema.Int) });

const Entry = Schema.Struct({
  id: Whole,
  domain: Schema.Struct({ name: Schema.String, extension: Schema.String }),
  status: Schema.String,
  /** How it came into the account: `NEW`, `TRADE` or `TRANSFER`. */
  type: Text,
  autorenew: Text,
  is_locked: Flag,
  is_premium: Flag,
  is_private_whois_enabled: Flag,
  /** Whether another registrant can be told like any other change. */
  modify_owner_allowed: Flag,
  /** The day by which it has to be renewed. That of the registry may be later, and does not count. */
  renewal_date: Text,
  /** Until when it can be had back for the price of a renewal, and until when at all. */
  soft_quarantine_expiry_date: Text,
  hard_quarantine_expiry_date: Text,
  restorable_until: Text,
  name_servers: maybe(Schema.Array(Schema.Struct({ name: Domain.HostName }))),
  ns_group: Text,
  owner_handle: Text,
  admin_handle: Text,
  tech_handle: Text,
  billing_handle: Text,
  additional_data: maybe(Schema.Record(Schema.String, Schema.Unknown)),
});
type Entry = typeof Entry.Type;
const Entries = Schema.Struct({ results: maybe(Schema.Array(Entry)) });
const Ordered = Schema.Struct({ status: Schema.String });

const Price = Schema.Struct({ price: Schema.Finite, currency: Domain.CurrencyCode });
/** What Openprovider pays for it, which it wants to have accepted, and what the operator pays. */
const Prices = Schema.Struct({ product: maybe(Price), reseller: maybe(Price) });
const PriceOfName = Schema.Struct({ is_premium: Flag, price: Prices });
const Check = Schema.Struct({
  domain: Schema.String,
  status: Schema.String,
  reason: Text,
  is_premium: Flag,
  premium: maybe(
    Schema.Struct({
      currency: maybe(Schema.String),
      price: maybe(Schema.Struct({ create: maybe(Schema.Finite) })),
    }),
  ),
});
type Check = typeof Check.Type;
const Checks = Schema.Struct({ results: maybe(Schema.Array(Check)) });

const Script = Schema.Struct({ value: Schema.String, description: Text });
const Scripts = Schema.Struct({ supported_idn_scripts: maybe(Schema.Array(Script)) });
const Extension = Schema.Struct({
  name: Schema.String,
  transfer_available: Flag,
  prices: Schema.Struct({
    create_price: maybe(Prices),
    transfer_price: maybe(Prices),
    renew_price: maybe(Prices),
    restore_price: maybe(Prices),
  }),
});
const Account = Schema.Struct({
  balance: Schema.Finite,
  settings: Schema.Struct({ currency: Domain.CurrencyCode }),
});
const Code = Schema.Struct({ auth_code: maybe(Schema.RedactedFromValue(Schema.String)) });
const Mail = Schema.Struct({ domain: Schema.String, email: Schema.String, status: Schema.String });
const Suggestion = Schema.Struct({ domain: Schema.String, tld: Schema.String });
const Created = Schema.Struct({ handle: Schema.NonEmptyString });
const Nameserver = Schema.Struct({ name: Domain.HostName, ip: Text, ip6: Text });

const Row = Schema.Struct({
  name: Text,
  type: Schema.String,
  value: Schema.String,
  ttl: maybe(Whole),
  prio: maybe(Whole),
});
type Row = typeof Row.Type;
const Records = Schema.Struct({ id: Whole, records: maybe(Schema.Array(Row)) });

const notHere = "The domain is not in the account.";
const notLetIn = "The registrar does not let the account in.";
const noReason = "The registrar did not do it and gives no reason.";

/** Those of several things that make sense. */
const sound =
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  (found: ReadonlyArray<unknown>): ReadonlyArray<S["Type"]> =>
    Array.getSomes(Array.map(found, (one) => Schema.decodeUnknownOption(schema)(one)));

/** A moment as Openprovider writes it, which has zeros for none. */
const momentOf = (text: string | null | undefined): Option.Option<DateTime.Zoned> =>
  pipe(
    DateTime.make(`${text ?? ""} UTC`),
    Option.flatMap((written) => DateTime.makeZoned(written, { timeZone: ownZone, adjustForTimeZone: true })),
  );

const dayOf = (text: string | null | undefined): Domain.CalendarDate | null =>
  pipe(
    momentOf(text),
    Option.map((moment) => Domain.CalendarDate.make(DateTime.formatIsoDateUtc(moment))),
    Option.getOrNull,
  );

const isAhead = (now: DateTime.DateTime, text: string | null | undefined): boolean =>
  Option.exists(momentOf(text), DateTime.isGreaterThan(now));

const nameIn = ({ extension, name }: Entry["domain"]) => Schema.decodeOption(Domain.HostName)(`${name}.${extension}`);

const nameserversOf = ({ name_servers }: Entry): ReadonlyArray<Domain.HostName> =>
  Array.map(name_servers ?? [], ({ name }) => name);

const inAccount = (status: "active" | "expired" | "cancelled", entry: Entry): Registrar.Information => ({
  status,
  expiresOn: dayOf(entry.renewal_date),
  nameservers: nameserversOf(entry),
  isLocked: isYes(entry.is_locked),
});

/** A domain that is not there yet. */
const coming = ({ type }: Entry, moving: Registrar.Information): Registrar.Information =>
  type === "NEW" ? Registrar.beingRegistered : moving;

/** The status of a deleted domain that nobody can have back. */
const gone = "gone";

const statusOf = (entry: Entry, now: DateTime.DateTime): string =>
  entry.status === "DEL" &&
  !Array.some([entry.restorable_until, entry.hard_quarantine_expiry_date, entry.soft_quarantine_expiry_date], (until) =>
    isAhead(now, until),
  )
    ? gone
    : entry.status;

/** What each status means. The first that several entries of one name have is the one that counts. */
const states: ReadonlyArray<readonly [status: string, told: (entry: Entry) => Registrar.Information]> = [
  ["ACT", (entry) => inAccount("active", entry)],
  // It was ordered back, and the registry takes its time.
  ["RRQ", (entry) => inAccount("expired", entry)],
  ["REQ", (entry) => coming(entry, Registrar.onItsWay)],
  // Another customer of Openprovider has to let it go.
  ["PEN", (entry) => coming(entry, Registrar.waitingFor("release", null))],
  ["SCH", (entry) => coming(entry, Registrar.onItsWay)],
  ["DEL", (entry) => inAccount("expired", entry)],
  ["FAI", () => Registrar.didNotCome("The order failed at the registrar.")],
  [gone, (entry) => inAccount("cancelled", entry)],
];

/** How an order stands that was just given. */
const isUnderWay = HashSet.make("REQ", "PEN", "SCH");

const inParts = (name: Domain.HostName) => {
  const [label, extension] = Registrar.split(name);
  return { name: label, extension };
};
/** The same in the parameters of an address. */
const asParameters = (name: Domain.HostName) => {
  const { extension, name: label } = inParts(name);
  return { "domain.name": label, "domain.extension": extension };
};

const leadingTo = (nameservers: ReadonlyArray<Domain.HostName>) =>
  Array.isReadonlyArrayNonEmpty(nameservers)
    ? { name_servers: Array.map(nameservers, (name) => ({ name })) }
    : { ns_group: ownServers };

const costOf = (price: typeof Price.Type | null | undefined): Registrar.Cost | null =>
  price === null || price === undefined
    ? null
    : pipe(
        BigDecimal.fromString(`${price.price}`),
        Option.match({ onNone: () => null, onSome: (amount) => ({ amount, currency: price.currency }) }),
      );

/** What the operator pays. Zero stands for what is not offered, but for a transfer that costs nothing. */
const ownCost = (prices: typeof Prices.Type | null | undefined): Registrar.Cost | null => costOf(prices?.reseller);
const aboveZero = (cost: Registrar.Cost | null): Registrar.Cost | null =>
  cost !== null && BigDecimal.isPositive(cost.amount) ? cost : null;

/** What the registry wants for the registration of a name. */
const wantedPrice = ({ premium }: Check): typeof Price.Type | null =>
  pipe(
    Schema.decodeUnknownOption(Price)({ price: premium?.price?.create, currency: premium?.currency }),
    Option.getOrNull,
  );

/** Goes on with a price that is no more than what was accepted. */
const accept = (price: typeof Price.Type | null | undefined, accepted: Registrar.Cost | null) => {
  const cost = costOf(price);
  return price !== null &&
    price !== undefined &&
    cost !== null &&
    accepted !== null &&
    cost.currency === accepted.currency &&
    !BigDecimal.isGreaterThan(cost.amount, accepted.amount)
    ? Effect.succeed(price.price)
    : Failure.refused("The registrar does not sell the name at this price.");
};

const englishOf = (type: "language" | "script", code: string): string =>
  new Intl.DisplayNames("en", { type }).of(code) ?? code;

/** Words without regard to capitals. */
const called = (text: string): string => String.toLowerCase(String.trim(text));

/**
 * What a registry calls the language of a name. Each has its own words: the
 * code of the language with or without a country, the code of its script, or
 * one that only the description explains.
 */
const scriptOf = (language: string, scripts: ReadonlyArray<typeof Script.Type>): Option.Option<string> => {
  const { region = "", script = "" } = new Intl.Locale(language).maximize();
  const ways: ReadonlyArray<(one: typeof Script.Type) => boolean> = [
    ({ value }) => called(value) === called(`${language}-${region}`),
    ({ value }) => called(value) === called(language),
    ({ description }) =>
      called(String.replace(/\(.*$/, "")(description ?? "")) === called(englishOf("language", language)),
    ({ value }) => called(value) === called(script),
    ({ description }) => called(description ?? "") === called(englishOf("script", script)),
  ];
  return pipe(
    Array.map(ways, (way) => Array.findFirst(scripts, way)),
    Option.firstSomeOf,
    Option.map(({ value }) => value),
  );
};

const withoutDot = String.replace(/\.$/, "");

/** A host as wsctl writes it, whether or not the domain stands behind it. */
const hostIn = (domain: Domain.HostName, host: string): string => {
  const plain = withoutDot(String.toLowerCase(host));
  if (plain === "" || plain === domain) return "@";
  return String.endsWith(`.${domain}`)(plain) ? String.slice(0, -domain.length - 1)(plain) : plain;
};
/** The domain itself has no name there. */
const nameOf = (host: string) => (host === "@" ? {} : { name: host });

/** Text within quotation marks, of which none holds more than 255 characters. */
const quoted = (text: string): string =>
  pipe(
    Array.chunksOf(Array.fromIterable(text), 255),
    Array.map((part) => `"${String.replaceAll(/["\\]/g, "\\$&")(Array.join(part, ""))}"`),
    Array.join(" "),
  );
const unquoted = (value: string): string =>
  String.startsWith('"')(value)
    ? pipe(
        Array.fromIterable(String.matchAll(/"((?:\\.|[^"\\])*)"/g)(value)),
        Array.map(([, part]) => String.replaceAll(/\\(.)/g, "$1")(part ?? "")),
        Array.join(""),
      )
    : value;

/** What a record says, in the fields of Openprovider. */
type Said = Pick<Row, "prio" | "type" | "value">;

const cannotTell = ({ _tag }: Registrar.ZoneRecord) =>
  Failure.unsupported(`The registrar cannot be told of records of the kind ${_tag}.`);

const saidOf: (record: Registrar.ZoneRecord) => Effect.Effect<Said, Failure.ModuleError> = Registrar.ZoneRecord.match({
  A: ({ _tag: type, address: value }) => Effect.succeed({ type, value }),
  AAAA: ({ _tag: type, address: value }) => Effect.succeed({ type, value }),
  CNAME: ({ _tag: type, target: value }) => Effect.succeed({ type, value }),
  MX: ({ _tag: type, priority: prio, target: value }) => Effect.succeed({ type, value, prio }),
  TXT: ({ _tag: type, text }) => Effect.succeed({ type, value: quoted(text) }),
  SRV: ({ _tag: type, port, priority: prio, target, weight }) =>
    Effect.succeed({ type, value: `${weight} ${port} ${target}`, prio }),
  CAA: ({ _tag: type, isCritical, rule, value }) =>
    Effect.succeed({ type, value: `${Registrar.flagOf(isCritical)} ${rule} "${value}"` }),
  NS: cannotTell,
  Redirect: cannotTell,
  Frame: cannotTell,
});

const rowOf = (record: Registrar.ZoneRecord) =>
  Effect.map(saidOf(record), (said) => ({ ...nameOf(record.host), ...said, ttl: record.ttl }));

/** A record as Openprovider is able to keep it. */
const keptOf = (record: Registrar.ZoneRecord): Registrar.ZoneRecord => ({
  ...record,
  ttl: Option.getOrElse(
    Array.findFirst(lifetimes, (one) => one >= record.ttl),
    () => day,
  ),
});

/** The fields of a record by its kind. */
const partsOf = ({ type, value }: Row) => {
  if (type === "SRV") {
    const [weight, port = "", target = ""] = String.split(/\s+/)(String.trim(value));
    return { weight: Number(weight), port: Number(port), target: withoutDot(target) };
  }
  if (type === "CAA") {
    const [flag, rule = "", ...said] = String.split(/\s+/)(String.trim(value));
    return Registrar.certificateRule(flag, rule, unquoted(Array.join(said, " ")));
  }
  return { address: value, target: withoutDot(value), text: unquoted(value) };
};

/** A record that is there, of a kind that wsctl changes, and how it is written there. */
interface Known {
  readonly record: Registrar.ZoneRecord;
  readonly row: Row;
}

const kinds = ["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "CAA"] as const;

/** What wsctl makes of a row, if it can: otherwise the row in one line. */
const knownOf =
  (domain: Domain.HostName) =>
  (row: Row): Result.Result<Known, string> => {
    const host = hostIn(domain, row.name ?? "");
    return pipe(
      Array.contains<string>(kinds, row.type)
        ? Schema.decodeUnknownOption(Registrar.ZoneRecord)({
            _tag: row.type,
            host,
            ttl: row.ttl ?? day,
            priority: row.prio ?? 0,
            ...partsOf(row),
          })
        : Option.none(),
      Option.map((record) => ({ record, row })),
      Result.fromOption(() => `${host} ${row.type} ${row.value}`),
    );
  };

/** What Openprovider writes into every zone by itself: who answers for it. */
const isOwn =
  (domain: Domain.HostName) =>
  ({ name, type }: Row): boolean =>
    type === "SOA" || (type === "NS" && hostIn(domain, name ?? "") === "@");

/** The row as it has to be named to be changed. */
const asThere = ({ record: { host }, row }: Known) => ({ ...row, name: host === "@" ? "" : host });

/**
 * What leads from the records that are there to those that are wanted. Some
 * have to go before others can come, as a name that is an alias has nothing
 * else.
 */
const planOf = (present: ReadonlyArray<Known>, records: ReadonlyArray<Registrar.ZoneRecord>) => {
  const wanted = Array.dedupeWith(Array.map(records, keptOf), Registrar.isAlike);
  const missing = Array.filter(wanted, (one) => !Array.some(present, ({ record }) => Equal.equals(record, one)));
  const [changed, added] = Array.partition(missing, (record) =>
    pipe(
      Array.findFirst(present, (known) => Registrar.replaces(record, known.record)),
      Option.map((from) => ({ record, from })),
      Result.fromOption(() => record),
    ),
  );
  const surplus = Array.filter(present, (known) => !Array.some(wanted, (one) => Registrar.replaces(one, known.record)));
  const [inTheWay, left] = Array.partition(surplus, (known) =>
    Array.some(added, (record) => Registrar.excludes(record, known.record))
      ? Result.succeed(known)
      : Result.fail(known),
  );
  return { changed, inTheWay, added, left };
};

const hostOf = ({ ip, ip6, name }: typeof Nameserver.Type): ReadonlyArray<Registrar.Host> => {
  const addresses = sound(Schema.Union([Registrar.Ipv4, Registrar.Ipv6]))([ip, ip6]);
  return Array.isReadonlyArrayNonEmpty(addresses) ? [{ name, addresses }] : [];
};

/** What an answer brings, unless it is a failure. */
const dataOf = ({ code, data, desc }: Envelope): Effect.Effect<unknown, Failure.ModuleError> => {
  if (code === 0) return Effect.succeed(data);
  const words = desc || noReason;
  if (HashSet.has(passing, code)) return Failure.unreachable(words);
  // What the registry says of it stands apart.
  const more = Option.filter(Schema.decodeUnknownOption(Schema.NonEmptyString)(data), (text) => text !== desc);
  return Failure.refused(Option.match(more, { onNone: () => words, onSome: (text) => `${words} (${text})` }));
};

const read =
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  (data: unknown): Effect.Effect<S["Type"], Failure.ModuleError> =>
    Effect.catch(Schema.decodeUnknownEffect(schema)(data), () => Failure.undocumented);

const isFree = ({ status }: Check): boolean => status === "free";

const beingRestored = Failure.unreachable("The registrar is still getting the domain back. Try again later.");

const connect = Effect.fnUntraced(function* (http: Http.Http["Service"], settings: typeof Settings.Type) {
  const base = `https://${settings.sandbox ? "api.sandbox.openprovider.nl" : "api.openprovider.eu"}/v1`;

  const exchange = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.flatMap(Http.exchange(http.verifying, request), (answer): Effect.Effect<Envelope, Failure.ModuleError> =>
      // Whoever is not let in may be told so by the status alone.
      answer.status === 401
        ? Http.json(Envelope)(answer).pipe(
            Effect.map(({ desc }) => ({ code: unauthorized, desc: desc || notLetIn })),
            Effect.orElseSucceed(() => ({ code: unauthorized, desc: notLetIn })),
          )
        : Http.json(Envelope)(answer),
    );

  /**
   * The token for a name and its password. Openprovider refuses whoever signs
   * in too often, so it is kept for as long as it serves.
   */
  const tokens = yield* Cache.makeWith(
    (username: string) =>
      exchange(
        HttpClientRequest.post(`${base}/auth/login`).pipe(
          HttpClientRequest.bodyJsonUnsafe({ username, password: Redacted.value(settings.password) }),
        ),
      ).pipe(
        // Nothing but the reason is told of a failure, as the rest may repeat what was sent.
        Effect.flatMap(({ code, data, desc }) => dataOf(code === 0 ? { code, data } : { code, desc: desc ?? null })),
        Effect.flatMap(read(Login)),
        Effect.map(({ token }) => token),
      ),
    {
      capacity: 1,
      timeToLive: Exit.match({ onFailure: () => Duration.zero, onSuccess: () => tokenLife }),
    },
  );

  /** Sends a request with the token, and once more with a new one if that is refused. */
  const send = Effect.fn("Openprovider.send")(function* (request: HttpClientRequest.HttpClientRequest) {
    const attempt = Effect.gen(function* () {
      const token = yield* Cache.get(tokens, settings.username);
      return { token, answer: yield* exchange(HttpClientRequest.bearerToken(request, token)) };
    });
    const { answer, token } = yield* attempt;
    if (answer.code !== unauthorized) return answer;
    // Another request may have brought a new one meanwhile, which stays.
    yield* Cache.invalidateWhen(tokens, settings.username, (kept) => kept === token);
    return (yield* attempt).answer;
  });

  const getting = (path: string, parameters: Readonly<Record<string, UrlParams.Coercible>>) =>
    send(HttpClientRequest.get(`${base}/${path}`, { urlParams: parameters }));
  const get = <S extends Schema.ConstraintDecoder<unknown>>(
    path: string,
    parameters: Readonly<Record<string, UrlParams.Coercible>>,
    schema: S,
  ) =>
    getting(path, parameters).pipe(
      Effect.flatMap((answer) => (HashSet.has(nothing, answer.code) ? Effect.succeed({}) : dataOf(answer))),
      Effect.flatMap(read(schema)),
    );

  const telling = (method: HttpMethod.HttpMethod, path: string, body: Readonly<Record<string, unknown>>) =>
    send(HttpClientRequest.make(method)(`${base}/${path}`).pipe(HttpClientRequest.bodyJsonUnsafe(body)));
  /** Orders or adds something. */
  const tell = (path: string, body: Readonly<Record<string, unknown>>) =>
    Effect.flatMap(telling("POST", path, body), dataOf);
  /** Changes something that is there. */
  const put = (path: string, body: Readonly<Record<string, unknown>>) =>
    Effect.flatMap(telling("PUT", path, body), (answer) =>
      HashSet.has(unchanged, answer.code) ? Effect.void : Effect.asVoid(dataOf(answer)),
    );
  const post = <S extends Schema.ConstraintDecoder<unknown>>(
    path: string,
    body: Readonly<Record<string, unknown>>,
    schema: S,
  ) => Effect.flatMap(tell(path, body), read(schema));

  /** Everything that a list has, which it tells by pages. */
  const everything = <S extends Schema.ConstraintDecoder<unknown>>(
    path: string,
    parameters: Readonly<Record<string, UrlParams.Coercible>>,
    schema: S,
  ) =>
    Stream.paginate(0, (offset) =>
      Effect.map(get(path, { ...parameters, limit: pageSize, offset }, List), ({ results, total }) => {
        const some = results ?? [];
        const next = offset + some.length;
        const isLast = Array.isReadonlyArrayEmpty(some) || next >= (total ?? 0);
        return [sound(schema)(some), isLast ? Option.none() : Option.some(next)] as const;
      }),
    ).pipe(Stream.runCollect);

  const listed = (name: Domain.HostName, more: Readonly<Record<string, boolean>>) =>
    Effect.map(get("domains", { full_name: name, with_additional_data: true, ...more }, Entries), ({ results }) =>
      Array.filter(results ?? [], ({ domain }) => Option.contains(nameIn(domain), name)),
    );
  /**
   * What the account has under a name: a domain, and orders for it that failed.
   * One that is deleted may be told only if it is asked for.
   */
  const entriesOf = Effect.fn("Openprovider.entriesOf")(function* (name: Domain.HostName) {
    const entries = yield* listed(name, {});
    return Array.isReadonlyArrayEmpty(entries) ? yield* listed(name, { is_deleted: true }) : entries;
  });

  /** The entry of a domain that counts, and what it means. */
  const standing = Effect.fn("Openprovider.standing")(function* (name: Domain.HostName) {
    const entries = yield* entriesOf(name);
    const now = yield* DateTime.now;
    const known = pipe(
      Array.map(states, ([status, told]) =>
        Option.map(
          Array.findFirst(entries, (entry) => statusOf(entry, now) === status),
          (entry) => ({ entry, told: told(entry) }),
        ),
      ),
      Option.firstSomeOf,
    );
    if (Option.isSome(known)) return known.value;
    return yield* Array.isReadonlyArrayEmpty(entries) ? Failure.refused(notHere) : Failure.undocumented;
  });
  const entryOf = (name: Domain.HostName) => Effect.map(standing(name), ({ entry }) => entry);
  const find = (name: Domain.HostName) => Effect.map(standing(name), ({ told }) => told);

  /** Changes a domain, and leaves its renewal to wsctl. */
  const change = (name: Domain.HostName, { id }: Entry, fields: Readonly<Record<string, unknown>>) =>
    put(`domains/${id}`, { id, domain: inParts(name), autorenew: "off", ...fields });

  const discard = (path: string, parameters: Readonly<Record<string, string>>) =>
    Effect.asVoid(Effect.flatMap(send(HttpClientRequest.delete(`${base}/${path}`, { urlParams: parameters })), dataOf));
  const remove = (name: Domain.HostName, { id }: Entry) => discard(`domains/${id}`, asParameters(name));

  const customersWith = (email: string) =>
    Effect.map(
      everything("customers", { email_pattern: email, with_additional_data: true }, Customer),
      Array.filter(({ is_deleted }) => !isYes(is_deleted)),
    );

  /**
   * The handles of some people. Only those are added that neither the domain
   * nor the account has, so that they do not pile up, and equal ones are one.
   * None is changed, as other domains may have it too.
   */
  const identify = Effect.fn("Openprovider.identify")(function* (
    name: Domain.HostName,
    wanted: Readonly<Record<Registrar.Role, Wanted>>,
    present: ReadonlyArray<Customer>,
  ) {
    const { extension } = inParts(name);
    const known = yield* Ref.make<ReadonlyArray<readonly [Wanted, string]>>([]);
    const add = Effect.fnUntraced(function* (one: Wanted) {
      const among = (customers: ReadonlyArray<Customer>) => Array.findFirst(customers, isOne(one, extension));
      const found = among(present);
      const kept = Option.isSome(found) ? found : among(yield* customersWith(one.fields.email));
      return Option.isSome(kept)
        ? kept.value.handle
        : (yield* post("customers", customerOf(one, extension), Created)).handle;
    });
    const handleOf = Effect.fnUntraced(function* (one: Wanted) {
      const before = Array.findFirst(yield* Ref.get(known), ([other]) => Equal.equals(other, one));
      if (Option.isSome(before)) return before.value[1];
      const handle = yield* add(one);
      yield* Ref.update(known, Array.append([one, handle] as const));
      return handle;
    });
    return yield* Effect.all({
      owner_handle: handleOf(wanted.registrant),
      admin_handle: handleOf(wanted.admin),
      tech_handle: handleOf(wanted.tech),
      billing_handle: handleOf(wanted.billing),
    });
  });

  const check = Effect.fn("Openprovider.check")(function* (names: ReadonlyArray<Domain.HostName>) {
    const { results } = yield* post("domains/check", { domains: Array.map(names, inParts), with_price: true }, Checks);
    return Array.flatMap(results ?? [], (found) =>
      Option.match(Schema.decodeOption(Domain.HostName)(found.domain), {
        onNone: () => [],
        onSome: (name) => [{ name, found }],
      }),
    );
  });

  const priceOf = (name: Domain.HostName, operation: "renew" | "restore") =>
    get("domains/prices", { ...asParameters(name), operation, period: 1 }, PriceOfName);

  /**
   * Goes on if what is done to a domain costs no more than usual, or than was
   * accepted. The order itself cannot say how much it may cost.
   */
  const agree = Effect.fn("Openprovider.agree")(function* (
    name: Domain.HostName,
    entry: Entry,
    operation: "renew" | "restore",
    accepted: Registrar.Cost | null,
  ) {
    if (accepted === null && !isYes(entry.is_premium)) return;
    const { is_premium, price } = yield* priceOf(name, operation);
    if (isYes(is_premium)) yield* accept(price.product, accepted);
  });

  /** What the registry of a name calls its language. Nothing if it does not ask, or calls it nothing that is known. */
  const languageOf = Effect.fn("Openprovider.languageOf")(function* (name: Domain.HostName, language: string | null) {
    if (language === null) return {};
    const { supported_idn_scripts } = yield* get(`tlds/${inParts(name).extension}`, {}, Scripts);
    return Option.match(scriptOf(language, supported_idn_scripts ?? []), {
      onNone: () => ({}),
      onSome: (idn_script) => ({ idn_script }),
    });
  });

  /** Orders a domain, if the account has neither it nor an order for it. Whether the domain is there at once. */
  const order = Effect.fn("Openprovider.order")(function* (
    path: string,
    { contacts, fields, idProtection, name, nameservers, parameters }: Omit<Registrar.Transfer, "authCode" | "years">,
    own: Effect.Effect<
      {
        readonly more: Readonly<Record<string, unknown>>;
        readonly additional: Readonly<Record<string, string>>;
      },
      Failure.ModuleError
    >,
  ) {
    const ordered = yield* Registrar.orderOnce(
      find(name),
      Effect.gen(function* () {
        const { additional, more } = yield* own;
        const answers = Registrar.Attributes.answersOf(attributes, name, { fields, parameters });
        const handles = yield* identify(name, wantedFor(name, { contacts, fields }, answers), []);
        // An order that failed is in the way of another, and keeps its money back.
        yield* Effect.forEach(
          Array.filter(yield* entriesOf(name), ({ status }) => status === "FAI"),
          (entry) => remove(name, entry),
        );
        return yield* post(
          path,
          {
            domain: inParts(name),
            ...handles,
            ...leadingTo(nameservers),
            autorenew: "off",
            is_private_whois_enabled: idProtection,
            additional_data: { ...ofDomain(answers), ...additional },
            ...more,
          },
          Ordered,
        );
      }),
    );
    // What an earlier order brought is asked for.
    if (Option.isNone(ordered)) return (yield* find(name)).status === "active";
    const { status } = ordered.value;
    if (status === "FAI") return yield* Failure.refused(noReason);
    return status === "ACT" || (HashSet.has(isUnderWay, status) ? false : yield* Failure.undocumented);
  });

  const mailOf = Effect.fn("Openprovider.mailOf")(function* (name: Domain.HostName) {
    const { results } = yield* get("customers/verifications/emails/domains", { domain: name }, List);
    return Array.findFirst(sound(Mail)(results ?? []), ({ domain }) =>
      Option.contains(Schema.decodeOption(Domain.HostName)(domain), name),
    );
  });

  /** The zone of a domain, if it has one. */
  const zoneOf = Effect.fn("Openprovider.zoneOf")(function* (name: Domain.HostName) {
    const answer = yield* getting(`dns/zones/${name}`, { with_records: true });
    return HashSet.has(noZone, answer.code)
      ? Option.none()
      : Option.some(yield* Effect.flatMap(dataOf(answer), read(Records)));
  });

  const nameserversWith = (pattern: string) => everything("dns/nameservers", { pattern }, Nameserver);

  return {
    get,
    getting,
    tell,
    put,
    post,
    discard,
    everything,
    standing,
    entryOf,
    find,
    change,
    remove,
    identify,
    check,
    priceOf,
    agree,
    languageOf,
    order,
    mailOf,
    zoneOf,
    nameserversWith,
  };
});

export const openprovider = Registrar.make({
  settings: Settings,
  abilities: [
    "authCode",
    "contacts",
    "verification",
    "idProtection",
    "hosts",
    "release",
    "removal",
    "restore",
    "inventory",
    "prices",
    "balance",
    "premium",
    "suggestions",
    "idn",
    "parameters",
  ],
  recordKinds: kinds,
  fields: Registrar.Attributes.askedIn(attributes),
  // Openprovider agrees for both sides and declines the lock for them. They are only told of it.
  onNewRegistrant: { asks: [], lock: null },
  open: Effect.fnUntraced(function* (settings) {
    const account = yield* connect(yield* Http.Http, settings);
    const { change, entryOf, find, get, order, post, put, standing, tell } = account;

    const check = Effect.fn("Openprovider.checkAll")(function* (names: ReadonlyArray<Domain.HostName>) {
      const answers = yield* Effect.forEach(Array.chunksOf(Array.dedupe(names), mostNames), account.check, {
        concurrency: "unbounded",
      });
      const known = Array.flatten(answers);
      return yield* Effect.forEach(names, (name) =>
        Option.match(
          Array.findFirst(known, (one) => one.name === name && isFree(one.found)),
          {
            onNone: () => Effect.succeed({ name, isAvailable: false, premium: null }),
            onSome: Effect.fnUntraced(function* ({ found }) {
              if (!isYes(found.is_premium)) return { name, isAvailable: true, premium: null };
              const { is_premium, price } = yield* account.priceOf(name, "renew");
              return {
                name,
                isAvailable: true,
                premium: {
                  register: costOf(wantedPrice(found)),
                  renew: isYes(is_premium) ? costOf(price.product) : null,
                },
              };
            }),
          },
        ),
      );
    });

    /** Gets a deleted domain back. */
    const reactivate = (name: Domain.HostName, { id }: Entry) =>
      Effect.asVoid(tell(`domains/${id}/restore`, { id, domain: inParts(name) }));

    /** Orders the years that a domain does not have yet. */
    const prolong = Effect.fn("Openprovider.prolong")(function* (
      { expiresOn, name, premium, years }: Parameters<Registrar.Registrar["renew"]>[0],
      entry: Entry,
    ) {
      // What a restoration adds is known once it is done, and nothing is paid before.
      if (entry.status === "RRQ") return yield* beingRestored;
      yield* account.agree(name, entry, "renew", premium);
      const renewal = tell(`domains/${entry.id}/renew`, { id: entry.id, domain: inParts(name), period: years });
      // For some days after its time a domain comes back for the price of a renewal, which adds one year.
      const isLate = entry.status === "DEL" && isAhead(yield* DateTime.now, entry.soft_quarantine_expiry_date);
      if (!isLate) return yield* renewal;
      if (years > 1) {
        return yield* Failure.refused("The registrar renews an expired domain for one year and no more.");
      }
      yield* reactivate(name, entry);
      const back = yield* standing(name);
      if (back.entry.status !== "ACT") return yield* beingRestored;
      // One that was deleted before its time comes back with the time that it had.
      return yield* Registrar.isRenewed(expiresOn, back.told.expiresOn) ? Effect.void : renewal;
    });

    const peopleOf = (handles: ReadonlyArray<string | null | undefined>) =>
      Effect.forEach(
        Array.dedupe(Array.filter(handles, Schema.is(Schema.NonEmptyString))),
        (handle) => get(`customers/${handle}`, { with_additional_data: true }, Customer),
        { concurrency: "unbounded" },
      );

    return {
      isTest: settings.sandbox,
      check,
      register: Effect.fn("Openprovider.register")(function* ({ language, premium, years, ...registration }) {
        const { name } = registration;
        const isActive = yield* order(
          "domains",
          registration,
          Effect.gen(function* () {
            const found = Array.findFirst(yield* account.check([name]), (one) => one.name === name);
            if (Option.isNone(found)) return yield* Failure.undocumented;
            const checked = found.value.found;
            if (!isFree(checked)) return yield* Failure.refused(checked.reason || "The name is not free.");
            const price = isYes(checked.is_premium)
              ? { accept_premium_fee: yield* accept(wantedPrice(checked), premium) }
              : {};
            return { more: { period: years, ...price }, additional: yield* account.languageOf(name, language) };
          }),
        );
        return isActive ? "active" : "pending_registration";
      }),
      // A transfer gives one year or none, whatever was ordered.
      transfer: ({ authCode, ...registration }) =>
        Effect.asVoid(
          order(
            "domains/transfer",
            registration,
            Effect.sync(() => ({
              more: { period: 1, ...(authCode !== null && { auth_code: Redacted.value(authCode) }) },
              additional: {},
            })),
          ),
        ),
      renew: Effect.fn("Openprovider.renew")(function* (renewal) {
        const { entry, told } = yield* standing(renewal.name);
        // Before anything else, so that Openprovider does not pay for another year.
        if (entry.status === "ACT" && entry.autorenew !== "off") yield* change(renewal.name, entry, {});
        if (!Registrar.isRenewed(renewal.expiresOn, told.expiresOn)) yield* prolong(renewal, entry);
      }),
      find,
      setNameservers: Effect.fn("Openprovider.setNameservers")(function* (name, nameservers) {
        const entry = yield* entryOf(name);
        const isThere = Array.isReadonlyArrayNonEmpty(nameservers)
          ? Registrar.haveSame(nameservers, nameserversOf(entry))
          : entry.ns_group === ownServers;
        if (!isThere) yield* change(name, entry, leadingTo(nameservers));
      }),
      setLock: Effect.fn("Openprovider.setLock")(function* (name, isLocked) {
        const entry = yield* entryOf(name);
        if (isYes(entry.is_locked) !== isLocked) yield* change(name, entry, { is_locked: isLocked });
      }),
      authCode: Effect.fn("Openprovider.authCode")(function* (name) {
        const { id } = yield* entryOf(name);
        const answer = yield* account.getting(`domains/${id}/authcode`, asParameters(name));
        if (answer.code === mailed) return null;
        const { auth_code } = yield* Effect.flatMap(dataOf(answer), read(Code));
        // A domain may have none until one is made.
        if (auth_code !== null && auth_code !== undefined && Redacted.value(auth_code) !== "") return auth_code;
        const made = yield* post(`domains/${id}/authcode/reset`, { id, domain: inParts(name) }, Code);
        return made.auth_code !== null && made.auth_code !== undefined && Redacted.value(made.auth_code) !== ""
          ? made.auth_code
          : yield* Failure.refused("The registrar tells no code for this domain.");
      }),
      contacts: {
        get: Effect.fn("Openprovider.contacts.get")(function* (name) {
          const { admin_handle, billing_handle, owner_handle, tech_handle } = yield* entryOf(name);
          const people = yield* peopleOf([owner_handle, admin_handle, tech_handle, billing_handle]);
          const withHandle = (handle: string | null | undefined) =>
            Array.findFirst(people, (one) => one.handle === handle);
          const owner = withHandle(owner_handle);
          if (Option.isNone(owner)) return yield* Failure.undocumented;
          // Some registries have no other contacts.
          const inRole = (handle: string | null | undefined) =>
            personOf(Option.getOrElse(withHandle(handle), () => owner.value));
          return {
            registrant: personOf(owner.value),
            admin: inRole(admin_handle),
            tech: inRole(tech_handle),
            billing: inRole(billing_handle),
          };
        }),
        set: Effect.fn("Openprovider.contacts.set")(function* (name, contacts, { fields, parameters }) {
          const entry = yield* entryOf(name);
          const { admin_handle, billing_handle, owner_handle, tech_handle } = entry;
          const present = { owner_handle, admin_handle, tech_handle, billing_handle };
          const answers = Registrar.Attributes.answersOf(attributes, name, { fields, parameters });
          const handles = yield* account.identify(
            name,
            wantedFor(name, { contacts, fields }, answers),
            yield* peopleOf(Record.values(present)),
          );
          const changed = Record.filter(handles, (handle, role) => (present[role] || handle) !== handle);
          const ofName = ofDomain(Registrar.Attributes.answersOf(changeable, name, { fields, parameters }));
          if (Record.isEmptyReadonlyRecord(changed) && isTold(ofName, entry.additional_data ?? {})) return;
          yield* changed["owner_handle"] !== undefined && !isYes(entry.modify_owner_allowed ?? true)
            ? Failure.unsupported(
                "The registrar sells the change of the registrant of this domain as a trade, which is ordered on its website.",
              )
            : change(name, entry, { ...changed, additional_data: ofName });
        }),
      },
      verification: {
        get: (name) =>
          Effect.map(account.mailOf(name), (mail) => ({
            isVerified: Option.match(mail, { onNone: () => null, onSome: ({ status }) => status === "verified" }),
            change: null,
          })),
        resend: Effect.fn("Openprovider.verification.resend")(function* (name) {
          const mail = yield* account.mailOf(name);
          yield* Option.match(mail, {
            onNone: () => Failure.refused("The registrar does not ask the registrant of this domain to confirm."),
            onSome: ({ email }) => tell("customers/verifications/emails/restart", { email }),
          });
        }),
      },
      records: {
        get: Effect.fn("Openprovider.records.get")(function* (name) {
          const entry = yield* entryOf(name);
          const rows = Option.match(yield* account.zoneOf(name), {
            onNone: () => [],
            onSome: ({ records }) => records ?? [],
          });
          const [own, others] = Array.partition(rows, (row) =>
            isOwn(name)(row) ? Result.succeed(row) : Result.fail(row),
          );
          const [known, odd] = Array.separate(Array.map(others, knownOf(name)));
          const servers = Array.map(own, ({ value }) => withoutDot(String.toLowerCase(value)));
          const nameservers = nameserversOf(entry);
          return {
            isServed:
              entry.ns_group === ownServers ||
              (Array.isReadonlyArrayNonEmpty(nameservers) &&
                Array.every(nameservers, (one) => Array.contains<string>(servers, one))),
            records: Array.map(known, ({ record }) => record),
            others: odd,
          };
        }),
        set: Effect.fn("Openprovider.records.set")(function* (name, records: ReadonlyArray<Registrar.ZoneRecord>) {
          // Asked for before anything changes, as one of them may be refused.
          yield* Effect.forEach(records, saidOf);
          yield* entryOf(name);
          const zone = yield* account.zoneOf(name);
          const present = Option.match(zone, { onNone: () => [], onSome: (known) => known.records ?? [] });
          const [known] = Array.separate(Array.map(present, knownOf(name)));
          const { added, changed, inTheWay, left } = planOf(known, records);
          const adding = yield* Effect.forEach(added, rowOf);
          if (Option.isNone(zone)) {
            if (Array.isReadonlyArrayNonEmpty(adding)) {
              yield* tell("dns/zones", { domain: inParts(name), type: "master", records: adding });
            }
            return;
          }
          const edit = (edits: Readonly<Record<string, ReadonlyArray<unknown>>>) => {
            const some = Record.filter(edits, Array.isReadonlyArrayNonEmpty);
            return Record.isEmptyReadonlyRecord(some)
              ? Effect.void
              : put(`dns/zones/${name}`, { id: zone.value.id, name, records: some });
          };
          const updating = yield* Effect.forEach(changed, ({ from, record }) =>
            Effect.map(rowOf(record), (row) => ({ original_record: asThere(from), record: row })),
          );
          yield* edit({ remove: Array.map(inTheWay, asThere) });
          yield* edit({ update: updating, add: adding, remove: Array.map(left, asThere) });
        }),
      },
      idProtection: Effect.fn("Openprovider.idProtection")(function* (name, isOn) {
        const entry = yield* entryOf(name);
        if (isYes(entry.is_private_whois_enabled) !== isOn) {
          yield* change(name, entry, { is_private_whois_enabled: isOn });
        }
      }),
      hosts: {
        list: (name) =>
          Effect.map(
            account.nameserversWith(`*.${name}`),
            Array.flatMap((one) => (String.endsWith(`.${name}`)(one.name) ? hostOf(one) : [])),
          ),
        put: Effect.fn("Openprovider.hosts.put")(function* (_, { addresses, name }: Registrar.Host) {
          const [fourth, sixth] = Array.partition(addresses, (address) =>
            Schema.is(Registrar.Ipv4)(address) ? Result.succeed(address) : Result.fail(address),
          );
          if (sixth.length > 1 || fourth.length > 1) {
            return yield* Failure.unsupported("The registrar keeps one address of each version for a name server.");
          }
          const host = { name, ip: fourth[0] ?? "", ip6: sixth[0] ?? "" };
          const isThere = Array.some(yield* account.nameserversWith(name), (one) => one.name === name);
          return yield* isThere
            ? put(`dns/nameservers/${name}`, host)
            : tell("dns/nameservers", Record.filter(host, String.isNonEmpty));
        }),
        remove: Effect.fn("Openprovider.hosts.remove")(function* (_, name) {
          const isThere = Array.some(yield* account.nameserversWith(name), (one) => one.name === name);
          if (isThere) yield* account.discard(`dns/nameservers/${name}`, {});
        }),
      },
      release: Effect.fn("Openprovider.release")(function* (name, tag) {
        const { id } = yield* entryOf(name);
        yield* tell(`domains/${id}/transfer/approve`, {
          id,
          domain: inParts(name),
          approve: 1,
          registrar_tag: tag,
        });
      }),
      removal: Effect.fn("Openprovider.removal")(function* (name) {
        const { entry, told } = yield* standing(name);
        if (told.status === "active") yield* account.remove(name, entry);
      }),
      restore: Effect.fn("Openprovider.restore")(function* (name, premium) {
        const entry = yield* entryOf(name);
        // It is there, or on its way back.
        if (entry.status !== "DEL") return;
        yield* account.agree(name, entry, "restore", premium);
        yield* reactivate(name, entry);
      }),
      inventory: Effect.map(
        account.everything("domains", { status: "ACT" }, Entry),
        Array.flatMap((entry) =>
          Option.match(nameIn(entry.domain), {
            onNone: () => [],
            onSome: (name) => [{ name, expiresOn: dayOf(entry.renewal_date), isLocked: isYes(entry.is_locked) }],
          }),
        ),
      ),
      prices: Effect.map(
        account.everything("tlds", { status: "ACT", with_price: true }, Extension),
        Array.flatMap(({ name, prices, transfer_available }): ReadonlyArray<Registrar.ExtensionCosts> =>
          Option.match(Schema.decodeOption(Registrar.Extension)(`.${name}`), {
            onNone: () => [],
            onSome: (extension) => [
              {
                extension,
                register: aboveZero(ownCost(prices.create_price)),
                transfer: isYes(transfer_available) ? ownCost(prices.transfer_price) : null,
                renew: aboveZero(ownCost(prices.renew_price)),
                restore: aboveZero(ownCost(prices.restore_price)),
              },
            ],
          }),
        ),
      ),
      balance: Effect.flatMap(
        get("resellers", { with_settings: true }, Account),
        ({ balance, settings: { currency } }) =>
          Option.match(BigDecimal.fromString(`${balance}`), {
            onNone: () => Failure.undocumented,
            onSome: (amount) => Effect.succeed({ amount, currency }),
          }),
      ),
      suggestions: Effect.fn("Openprovider.suggestions")(function* (words, extensions, most) {
        const name = String.trim(words);
        if (name === "" || Array.isReadonlyArrayEmpty(extensions)) return [];
        const { results } = yield* post(
          "domains/suggest-name",
          { name, limit: most, sensitive: true, tlds: Array.map(extensions, String.slice(1)) },
          List,
        );
        const found = pipe(
          sound(Suggestion)(results ?? []),
          Array.filter(({ tld }) => Array.contains<string>(extensions, `.${String.toLowerCase(tld)}`)),
          Array.map(({ domain, tld }) => `${domain}.${tld}`),
          sound(Domain.HostName),
          Array.dedupe,
          Array.take(most),
        );
        // It does not say which of them are free.
        const checked = Array.isReadonlyArrayEmpty(found) ? [] : yield* check(found);
        return Array.flatMap(checked, ({ isAvailable, name: one }) => (isAvailable ? [one] : []));
      }),
    };
  }),
});
