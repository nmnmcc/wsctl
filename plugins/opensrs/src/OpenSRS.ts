/**
 * OpenSRS, the wholesale business of Tucows. All commands go to one address,
 * as documents in XML that are signed with the key.
 */
import { Domain, Failure, Http, Random, Registrar, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  BigDecimal,
  Context,
  DateTime,
  Effect,
  Option,
  Order,
  pipe,
  Predicate,
  Record,
  Redacted,
  Result,
  Schema,
  String,
  Struct,
} from "effect";
import { Digest, type SecureRandom } from "effect/crypto";

import { asked, dataOf, endOf, isTraded, placeOf, takesAnswers, toldOf } from "./attributes.ts";
import { isOne, isSame, peopleOf, Person, recordedOf, roleNames, rolesOf } from "./contacts.ts";
import { codeOf } from "./languages.ts";
import { attributesIn, exchange, type Reply, type Request, saidBy, succeeded, type Things } from "./protocol.ts";
import { addressesOf, Hosts, hostsBelow, keptIn, lineOf, recordsOf, Zone } from "./zone.ts";

const Settings = Schema.Struct({ username: Setting.Line, sandbox: Setting.Flag, apiKey: Setting.Secret });

/** How many names are looked up at the same time, as each takes a request of its own. */
const atOnce = 5;
/** How many domains are asked for at once. OpenSRS may tell fewer. */
const mostDomains = 1000;
/** How many orders of a domain are told at once. */
const mostOrders = 100;
/** The most suggestions that there are. */
const mostSuggestions = 100;

/** The name servers that answer with the records kept at OpenSRS. */
const ownNameservers = [
  Domain.HostName.make("ns1.systemdns.com"),
  Domain.HostName.make("ns2.systemdns.com"),
  Domain.HostName.make("ns3.systemdns.com"),
];
/** Keeps records for a domain, none of them from a template. */
const emptyTemplate = "*blank*";

/** Deposits are made in it, and everything is paid from them. */
const usDollar = Domain.CurrencyCode.make("USD");

/** OpenSRS does not want its prices of such names kept, so nobody is told any, and none of them is ordered. */
const unknownPremium: Registrar.Premium = { register: null, renew: null };
const noPremium = Failure.refused("Names that cost more are ordered on the website of OpenSRS only.");

/** Below these extensions names are proposed. */
const proposing = [".com", ".net", ".org", ".info", ".biz", ".us", ".mobi"];

const Flag = Schema.Literals(["0", "1"]);
const maybeMissing = Schema.optionalKey(Schema.String);
/** A list, which may come as nothing if it is empty. */
const listOf = <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  Schema.optionalKey(Schema.Union([Schema.Array(schema), Schema.Literal("")]));
const several = <A>(list: ReadonlyArray<A> | "" | undefined): ReadonlyArray<A> =>
  list === undefined || list === "" ? [] : list;

const Lookup = Schema.Struct({ status: Schema.Literals(["available", "taken"]), reason: maybeMissing });
const Belonging = Schema.Struct({ belongs_to_rsp: Flag });
const Details = Schema.Struct({
  expiredate: Schema.String,
  sponsoring_rsp: Flag,
  nameserver_list: listOf(Schema.Struct({ name: Domain.HostName, sortorder: maybeMissing })),
  contact_set: Schema.Struct({
    owner: Person,
    admin: Schema.optionalKey(Person),
    tech: Schema.optionalKey(Person),
    billing: Schema.optionalKey(Person),
  }),
  /** Of a domain of .ca. */
  legal_type: maybeMissing,
  tld_data: Schema.optionalKey(Schema.Unknown),
});
type Details = typeof Details.Type;
/** What a registry was told of a domain, by the places in which OpenSRS takes it. */
const ToldBefore = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.String));
const Status = Schema.Struct({ lock_state: maybeMissing, domain_supports: maybeMissing });
const Owner = Schema.Struct({
  contact_set: Schema.Struct({
    owner: Schema.Struct({
      status: Schema.optionalKey(
        Schema.Literals(["active", "pending_current_registrant", "pending_new_registrant", ""]),
      ),
    }),
  }),
});
const AuthCode = Schema.Struct({ domain_auth_info: maybeMissing });
const TransferStatus = Schema.Struct({ status: maybeMissing, reason: maybeMissing, unixtime: maybeMissing });
const PlacedOrder = Schema.Struct({
  id: Schema.FiniteFromString,
  order_date: Schema.String,
  status: Schema.String,
  type: Schema.String,
});
const Orders = Schema.Struct({ orders: listOf(PlacedOrder) });
const TransfersAway = Schema.Struct({
  transfers: listOf(Schema.Struct({ domain: Schema.String, status: Schema.String, request_date_epoch: maybeMissing })),
});
const Deleted = Schema.Struct({
  del_domains: listOf(
    Schema.Struct({
      name: Schema.String,
      reason: Schema.String,
      delete_date_epoch: maybeMissing,
      expiredate_epoch: maybeMissing,
    }),
  ),
});
/** What became of an order, which may be held back though it is called a success. */
const Ordered = Schema.Struct({
  id: maybeMissing,
  forced_pending: maybeMissing,
  async_reason: maybeMissing,
  queue_request_id: maybeMissing,
});
const Verified = Schema.Struct({
  registrant_verification_status: Schema.Literals([
    "admin_reviewing",
    "not_verified",
    "pending",
    "suspended",
    "unverified",
    "verified",
    "verifying",
  ]),
});
const Funds = Schema.Struct({ balance: Schema.String, hold_balance: Schema.String });
const Expiring = Schema.Struct({
  exp_domains: listOf(Schema.Struct({ name: Schema.String, expiredate: Schema.String })),
  total: Schema.FiniteFromString,
});
const Suggested = Schema.Struct({
  suggestion: Schema.optionalKey(
    Schema.Struct({
      items: listOf(Schema.Struct({ domain: Schema.String, status: Schema.String, reason: maybeMissing })),
    }),
  ),
});

const hostName = Schema.decodeOption(Domain.HostName);

/** The day of a moment such as `2027-01-03 06:48:18`. */
const dayIn = (moment: string): Option.Option<Domain.CalendarDate> =>
  Schema.decodeOption(Domain.CalendarDate)(String.slice(0, 10)(moment));

/** The day of a moment in seconds since 1970. */
const dayOf = (seconds = ""): Domain.CalendarDate | null =>
  pipe(
    Option.liftPredicate(seconds, String.isNonEmpty),
    Option.flatMap((some) => DateTime.makeZoned(Number(some) * 1000, { timeZone: "UTC" })),
    Option.match({ onNone: () => null, onSome: Domain.Days.ofInstant }),
  );

const today = DateTime.withCurrentZoneOffset(Domain.Days.today, 0);

/** The seconds since 1970 of a moment such as `16-OCT-2007 15:21:26`. */
const secondsIn = (moment: string): number =>
  pipe(
    Option.fromNullOr(/^(\d{1,2})-([A-Z]{3})-(\d{4}) (\d\d:\d\d:\d\d)$/i.exec(moment)),
    Option.flatMap(([, day, month, year, time]) => DateTime.make(`${day} ${month} ${year} ${time} GMT`)),
    Option.match({ onNone: () => 0, onSome: (instant) => DateTime.toEpochMillis(instant) / 1000 }),
  );

/** In what an order of a new domain has not ended yet: held back, sent to the registry, or waiting for somebody's consent. */
const openOrders = ["pending", "waiting", "pending_fax", "ca_owner_approval"];
const isOpen = ({ status }: typeof PlacedOrder.Type): boolean => Array.contains(openOrders, status);
const endedOrders = ["cancelled", "declined", "deleted"];
const newDomains = ["new", "premium", "sunrise"];

/** What a transfer that is under way waits for. */
const steps: Readonly<Record<string, Domain.TransferStep>> = {
  pending_admin: "checks",
  pending_owner: "consent",
  pending_registry: "release",
};

/** Something that has ended, and when. */
interface Past {
  readonly at: number;
  readonly what: Registrar.Information;
}

/** Why the account lost a domain, as far as that is known. OpenSRS writes one of the reasons in two ways. */
const losses: Readonly<Record<string, Registrar.Information["status"]>> = {
  auction: "cancelled",
  "by-request": "cancelled",
  "delete-domain-api": "cancelled",
  expired: "expired",
  transfered: "transferred_away",
  transferred: "transferred_away",
};

const nothing: Registrar.Information = { status: "cancelled", expiresOn: null, nameservers: [], isLocked: null };

const oneOrZero = (answer: boolean): number => (answer ? 1 : 0);

/** Name servers in their order, which begins with one. */
const listed = (nameservers: ReadonlyArray<Domain.HostName>): ReadonlyArray<Things> =>
  Array.map(nameservers, (name, index) => ({ name, sortorder: index + 1 }));

const expiryOf = ({ expiredate }: Details) =>
  Option.match(dayIn(expiredate), { onNone: () => Failure.undocumented, onSome: Effect.succeed });

const nameserversOf = ({ nameserver_list }: Details): ReadonlyArray<Domain.HostName> =>
  pipe(
    several(nameserver_list),
    Array.sortWith(({ sortorder = "" }) => Number(sortorder), Order.Number),
    Array.map(Struct.get("name")),
  );

const contactsIn = ({ contact_set: { admin, billing, owner, tech } }: Details): Record<Registrar.Role, Person> => ({
  registrant: owner,
  // Some registries have no other contacts.
  admin: admin ?? owner,
  tech: tech ?? owner,
  billing: billing ?? owner,
});

/** The people under the names of their roles at OpenSRS. */
const contactSet = (people: Readonly<Record<Registrar.Role, Person>>): Things => ({
  owner: people.registrant,
  admin: people.admin,
  tech: people.tech,
  billing: people.billing,
});

/** Current registrars that ask the registrant to agree are told where to write. */
const writesToOwner = ["be", "de", "eu", "it"];

const connect = (
  http: Http.Http["Service"],
  context: Context.Context<Digest.Digest | SecureRandom.SecureRandom>,
  { apiKey, sandbox, username }: typeof Settings.Type,
) => {
  const account = {
    address: `https://${sandbox ? "horizon.opensrs.net" : "rr-n1-tor.opensrs.net"}:55443/`,
    username,
    key: apiKey,
  };

  const ask = (request: Request) => exchange(http, Context.get(context, Digest.Digest), account, request);
  const run = (request: Request) => Effect.flatMap(ask(request), succeeded);
  const tell = (action: string, attributes: Things, more: Omit<Request, "action" | "attributes"> = {}) =>
    Effect.asVoid(run({ action, attributes, ...more }));

  const details = Effect.fn("OpenSRS.details")(function* (name: Domain.HostName, more: Things = {}) {
    const known = yield* Effect.flatMap(
      run({ action: "GET", attributes: { domain: name, type: "all_info", ...more } }),
      attributesIn(Details),
    );
    return known.sponsoring_rsp === "1"
      ? known
      : yield* Failure.refused("The domain belongs to another reseller of OpenSRS.");
  });

  const lockOf = (name: Domain.HostName) =>
    Effect.map(
      Effect.flatMap(run({ action: "GET", attributes: { domain: name, type: "status" } }), attributesIn(Status)),
      ({ domain_supports, lock_state }) =>
        domain_supports === "0" ? null : lock_state === "1" ? true : lock_state === "0" ? false : null,
    );

  const held = Effect.fn("OpenSRS.held")(function* (name: Domain.HostName) {
    const known = yield* details(name);
    const expiresOn = yield* expiryOf(known);
    const now = yield* today;
    return {
      status: Domain.Days.isBefore(expiresOn, now) ? "expired" : "active",
      expiresOn,
      nameservers: nameserversOf(known),
      isLocked: yield* Effect.catchIf(lockOf(name), Failure.isRefusal, () => Effect.succeed(null)),
    } satisfies Registrar.Information;
  });

  /** Tells of a domain that the account does not have, if that is certain. Otherwise it may be there. */
  const disowned = Effect.fn("OpenSRS.disowned")(function* (name: Domain.HostName, refusal: Failure.ModuleError) {
    const { belongs_to_rsp } = yield* Effect.flatMap(
      run({ action: "BELONGS_TO_RSP", attributes: { domain: name } }),
      attributesIn(Belonging),
    );
    if (belongs_to_rsp === "1") return yield* Failure.unreachable(refusal.detail);
    return yield* Effect.void;
  });

  const transferOf = (name: Domain.HostName) =>
    Effect.catchIf(
      Effect.flatMap(
        run({ action: "CHECK_TRANSFER", attributes: { domain: name, check_status: 1 } }),
        attributesIn(TransferStatus),
      ),
      Failure.isRefusal,
      (): Effect.Effect<typeof TransferStatus.Type> => Effect.succeed({}),
    );

  const ordersOf = (name: Domain.HostName) =>
    Effect.map(
      Effect.flatMap(
        run({ action: "GET_ORDERS_BY_DOMAIN", attributes: { domain: name, limit: mostOrders, page: 1 } }),
        attributesIn(Orders),
      ),
      ({ orders }) => Array.sortWith(several(orders), ({ id }) => id, Order.flip(Order.Number)),
    );

  /**
   * What is known of a domain that is not there: that it is still to come, or how it ended last, which is told by
   * `further` and by the last order.
   */
  const awaited = (
    name: Domain.HostName,
    further: Effect.Effect<ReadonlyArray<Past>, Failure.ModuleError>,
  ): Effect.Effect<Option.Option<Registrar.Information>, Failure.ModuleError> =>
    Effect.gen(function* () {
      const { reason = "", status = "undef", unixtime } = yield* transferOf(name);
      const step = steps[status];
      if (step !== undefined) return Option.some(Registrar.waitingFor(step, dayOf(unixtime)));
      if (!Array.contains(["cancelled", "completed", "undef", ""], status)) return yield* Failure.undocumented;
      const orders = yield* ordersOf(name);
      const ofNew = Array.filter(orders, ({ type }) => Array.contains(newDomains, type));
      if (Array.some(ofNew, isOpen)) return Option.some(Registrar.beingRegistered);
      // A transfer that OpenSRS holds back has not begun.
      const isHeld = status === "undef" || status === "";
      if (isHeld && Array.some(orders, (order) => order.type === "transfer" && isOpen(order))) {
        return Option.some(Registrar.onItsWay);
      }
      const last = Array.take(ofNew, 1);
      if (Array.some(last, ({ status: state }) => !Array.contains(["completed", ...endedOrders], state))) {
        return yield* Failure.undocumented;
      }
      const past = [
        ...(yield* further),
        ...(status === "cancelled"
          ? [{ at: Number(unixtime ?? 0), what: Registrar.didNotCome(reason || "Transfer cancelled") }]
          : []),
        ...pipe(
          last,
          Array.filter(({ status: state }) => Array.contains(endedOrders, state)),
          Array.map(({ id, order_date, status: state }) => ({
            at: secondsIn(order_date),
            what: Registrar.didNotCome(`Order ${id}: ${state}`),
          })),
        ),
      ];
      return Option.map(Array.last(Array.sortWith(past, ({ at }) => at, Order.Number)), ({ what }) => what);
    });

  const movedAway = (name: Domain.HostName) =>
    Effect.map(
      Effect.flatMap(
        run({ action: "GET_TRANSFERS_AWAY", attributes: { domain: name, status: "completed" } }),
        attributesIn(TransfersAway),
      ),
      ({ transfers }) =>
        pipe(
          several(transfers),
          Array.filter(({ domain, status }) => String.toLowerCase(domain) === name && status === "completed"),
          Array.map(({ request_date_epoch = "0" }): Past => ({
            at: Number(request_date_epoch),
            what: { ...nothing, status: "transferred_away" },
          })),
        ),
    );

  const lost = (name: Domain.HostName) =>
    Effect.map(
      Effect.flatMap(run({ action: "GET_DELETED_DOMAINS", attributes: { domain: name } }), attributesIn(Deleted)),
      ({ del_domains }) =>
        pipe(
          several(del_domains),
          Array.filter((one) => String.toLowerCase(one.name) === name),
          Array.flatMap(({ delete_date_epoch = "0", expiredate_epoch, reason }): ReadonlyArray<Past> => {
            const status = losses[String.toLowerCase(reason)];
            return status === undefined
              ? []
              : [
                  {
                    at: Number(delete_date_epoch),
                    what: {
                      ...nothing,
                      status,
                      expiresOn: status === "expired" ? dayOf(expiredate_epoch) : null,
                      ...(status === "cancelled" && { reason }),
                    },
                  },
                ];
          }),
        ),
    );

  const lookFor = (name: Domain.HostName, further: Effect.Effect<ReadonlyArray<Past>, Failure.ModuleError>) =>
    Effect.catchIf(held(name), Failure.isRefusal, (refusal) =>
      Effect.andThen(
        disowned(name, refusal),
        Effect.flatMap(
          awaited(name, further),
          Option.match({ onNone: () => Effect.fail(refusal), onSome: Effect.succeed }),
        ),
      ),
    );

  const find = (name: Domain.HostName) =>
    lookFor(
      name,
      Effect.map(Effect.all([movedAway(name), lost(name)]), (all) => Array.flatten(all)),
    );

  /** The same as far as it matters to an order, which does not ask how the domain ended before. */
  const present = (name: Domain.HostName) => lookFor(name, Effect.succeed([]));

  /** Who a domain belongs to at OpenSRS. Nobody signs in with it, and no two domains have the same. */
  const profile = Effect.all({
    reg_username: Random.text(16, "abcdefghijkmnopqrstuvwxyz23456789"),
    reg_password: Effect.map(
      Random.text(20, "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"),
      Redacted.make<string>,
    ),
  }).pipe(Effect.provide(context));

  /**
   * An order that OpenSRS cannot carry out stays there, and is carried out once somebody has paid in, even if it was
   * given up here. So it is cancelled, and what comes next is another order.
   */
  const settled = Effect.fn("OpenSRS.settled")(function* (name: Domain.HostName, reply: Reply) {
    const { async_reason, forced_pending, id, queue_request_id } = Option.getOrElse(
      Schema.decodeUnknownOption(Ordered)(reply.attributes),
      (): typeof Ordered.Type => ({}),
    );
    const isHeld = forced_pending !== undefined && !Array.contains(["", "0"], forced_pending);
    if (isHeld) {
      if (id !== undefined) {
        yield* Effect.catch(tell("PROCESS_PENDING", { order_id: id, command: "cancel" }), ({ detail }) =>
          Effect.logWarning(`OpenSRS: ${name}: order ${id} is still there: ${detail}`),
        );
      }
      // It may be called a success all the same.
      return yield* Failure.refused(
        `OpenSRS holds the order back, as if the name is taken or too little is paid in: ${saidBy(reply)}`,
      );
    }
    yield* succeeded(reply);
    return reply.response_code === "200" && `${async_reason ?? ""}${queue_request_id ?? ""}` === ""
      ? ("active" as const)
      : ("pending_registration" as const);
  });

  /** Orders a domain, and tells whether it is there. */
  const order = Effect.fn("OpenSRS.order")(function* (
    {
      contacts,
      fields,
      idProtection,
      name,
      parameters,
    }: Pick<Registrar.Transfer, "contacts" | "fields" | "idProtection" | "name" | "parameters">,
    own: Things,
  ) {
    const told = toldOf(name, { fields, parameters });
    const people = peopleOf({ contacts, fields, name });
    const { reg_password, reg_username } = yield* profile;
    const ordered = yield* Registrar.orderOnce(
      present(name),
      Effect.flatMap(
        ask({
          action: "SW_REGISTER",
          attributes: {
            domain: name,
            handle: "process",
            reg_username,
            reg_password,
            // Renewals are ordered by wsctl.
            auto_renew: 0,
            link_domains: 0,
            f_lock_domain: 1,
            f_whois_privacy: oneOrZero(idProtection),
            custom_tech_contact: 1,
            contact_set: contactSet(people),
            tld_data: dataOf(name, told),
            // The documentation has it in both places.
            legal_type: endOf(name) === "ca" ? told["legal_type"] : undefined,
            ...own,
          },
        }),
        (reply) => settled(name, reply),
      ),
    );
    return yield* Option.match(ordered, {
      onSome: Effect.succeed,
      onNone: () =>
        Effect.map(present(name), ({ status }) =>
          status === "active" ? ("active" as const) : ("pending_registration" as const),
        ),
    });
  });

  /** Nothing if OpenSRS keeps no records for the domain. It does not say so in any documented way. */
  const zoneOf = (name: Domain.HostName) =>
    Effect.catchIf(
      Effect.asSome(Effect.flatMap(run({ action: "GET_DNS_ZONE", attributes: { domain: name } }), attributesIn(Zone))),
      Failure.isRefusal,
      () => Effect.succeedNone,
    );

  const begin = (name: Domain.HostName) => tell("CREATE_DNS_ZONE", { domain: name });

  const assign = (name: Domain.HostName, nameservers: ReadonlyArray<Domain.HostName>) =>
    tell("ADVANCED_UPDATE_NAMESERVERS", { domain: name, op_type: "assign", assign_ns: nameservers }, { domain: name });

  const hostsOf = (domain: Domain.HostName) =>
    Effect.map(
      Effect.flatMap(
        run({ action: "GET", object: "NAMESERVER", domain, attributes: { domain, name: "all" } }),
        attributesIn(Hosts),
      ),
      hostsBelow(domain),
    );

  return { ask, run, tell, details, lockOf, find, settled, order, transferOf, zoneOf, begin, assign, hostsOf };
};

/** Some registry does not answer, still works on the name, or is none that OpenSRS knows. The others tell all the same. */
const untold = ["486", "701", "702", "703", "704", "705", "720"];

const amountOf = (text: string) => BigDecimal.fromString(String.replaceAll(",", "")(text));

export const opensrs = Registrar.make({
  settings: Settings,
  abilities: [
    "authCode",
    "contacts",
    "verification",
    "idProtection",
    "hosts",
    "release",
    "recall",
    "removal",
    "restore",
    "inventory",
    "balance",
    "suggestions",
    "idn",
    "parameters",
  ],
  recordKinds: ["A", "AAAA", "CNAME", "MX", "TXT", "SRV"],
  fields: asked,
  open: (settings) =>
    Effect.gen(function* () {
      const http = yield* Http.Http;
      const context = yield* Effect.context<Digest.Digest | SecureRandom.SecureRandom>();
      const account = connect(http, context, settings);
      const { details, find, hostsOf, order, run, tell, zoneOf } = account;

      const modify = (name: Domain.HostName, data: string, more: Things) =>
        tell("MODIFY", { domain: name, affect_domains: 0, data, ...more });

      const lookUp = Effect.fn("OpenSRS.lookUp")(function* (name: Domain.HostName) {
        const reply = yield* account.ask({ action: "LOOKUP", attributes: { domain: name } });
        if (Array.contains(untold, reply.response_code)) return Option.none();
        const { reason = "", status } = yield* Effect.flatMap(succeeded(reply), attributesIn(Lookup));
        return Option.some({
          name,
          isAvailable: status === "available",
          premium: /premium/i.test(reason) ? unknownPremium : null,
        });
      });

      return {
        isTest: settings.sandbox,
        check: (names) =>
          Effect.map(Effect.forEach(Array.dedupe(names), lookUp, { concurrency: atOnce }), Array.getSomes),
        register: ({ language, nameservers, premium, years, ...registration }) => {
          if (Predicate.isNotNull(premium)) return noPremium;
          const isForeign = Array.isReadonlyArrayNonEmpty(nameservers);
          return order(registration, {
            reg_type: "new",
            period: years,
            encoding_type: codeOf(language),
            custom_nameservers: 1,
            nameserver_list: listed(isForeign ? nameservers : ownNameservers),
            dns_template: isForeign ? undefined : emptyTemplate,
          });
        },
        transfer: ({ authCode, nameservers, ...registration }) => {
          const end = endOf(registration.name);
          const isForeign = Array.isReadonlyArrayNonEmpty(nameservers);
          // A domain of .eu would lose those that it has.
          const isLed = isForeign || end === "eu";
          return Effect.asVoid(
            order(registration, {
              reg_type: "transfer",
              // A transfer gives one year, whatever was ordered.
              period: 1,
              auth_info: authCode ?? undefined,
              change_contact: 1,
              owner_confirm_address: Array.contains(writesToOwner, end)
                ? registration.contacts.registrant.email
                : undefined,
              custom_nameservers: oneOrZero(isLed),
              custom_transfer_nameservers: oneOrZero(isLed),
              nameserver_list: isLed ? listed(isForeign ? nameservers : ownNameservers) : undefined,
              dns_template: isLed && !isForeign ? emptyTemplate : undefined,
            }),
          );
        },
        renew: Effect.fn("OpenSRS.renew")(function* ({ expiresOn, name, premium, years }) {
          if (Predicate.isNotNull(premium)) return yield* noPremium;
          const expiresNow = yield* Effect.flatMap(details(name), expiryOf);
          if (Registrar.isRenewed(expiresOn, expiresNow)) return yield* Effect.void;
          const reply = yield* account.ask({
            action: "RENEW",
            attributes: {
              domain: name,
              period: years,
              // An order for another year than the one in which it ends is refused, and so none is carried out twice.
              currentexpirationyear: Domain.Days.yearOf(expiresNow),
              handle: "process",
              auto_renew: 0,
            },
          });
          // An earlier order is still on its way to the registry.
          const isOrdered =
            reply.response_code === "555" || /already (been successfully )?renewed/i.test(reply.response_text ?? "");
          return yield* isOrdered ? Effect.void : Effect.asVoid(account.settled(name, reply));
        }),
        restore: (name, premium) =>
          Predicate.isNotNull(premium)
            ? noPremium
            : Effect.asVoid(Registrar.orderOnce(find(name), tell("REDEEM", { domain: name }))),
        find,
        setNameservers: Effect.fn("OpenSRS.setNameservers")(function* (name, nameservers) {
          if (!Array.isReadonlyArrayNonEmpty(nameservers)) {
            // Its name servers do not answer for a domain without records.
            if (Option.isNone(yield* zoneOf(name))) yield* account.begin(name);
            return yield* account.assign(name, ownNameservers);
          }
          const [, extension] = Registrar.split(name);
          return yield* Effect.catchIf(
            account.assign(name, nameservers),
            ({ detail }) => /not found at the registry/i.test(detail),
            () =>
              Effect.andThen(
                // Some registries know only name servers that they were told of.
                Effect.forEach(nameservers, (fqdn) =>
                  tell("REGISTRY_ADD_NS", { fqdn, tld: `.${extension}`, all: 0 }, { object: "NAMESERVER" }),
                ),
                account.assign(name, nameservers),
              ),
          );
        }),
        setLock: Effect.fn("OpenSRS.setLock")(function* (name, isLocked) {
          if ((yield* account.lockOf(name)) === isLocked) return;
          yield* modify(name, "status", { lock_state: oneOrZero(isLocked) });
        }),
        authCode: Effect.fn("OpenSRS.authCode")(function* (name) {
          const { domain_auth_info: code = "" } = yield* Effect.flatMap(
            run({ action: "GET", attributes: { domain: name, type: "domain_auth_info" } }),
            attributesIn(AuthCode),
          );
          return code === "" ? yield* Failure.refused("OpenSRS tells no code for this domain.") : Redacted.make(code);
        }),
        contacts: {
          // Those who have the domain, also while somebody still has to agree to others.
          get: (name) =>
            Effect.map(details(name, { active_contacts_only: 1 }), (known) =>
              Record.map(contactsIn(known), recordedOf),
            ),
          set: Effect.fn("OpenSRS.contacts.set")(function* (name, contacts: Registrar.Contacts, answers) {
            const known = yield* details(name);
            const now = contactsIn(known);
            const wanted = peopleOf({ contacts, fields: answers.fields, name });
            const told = toldOf(name, answers);
            const isCanadian = endOf(name) === "ca";
            const legalType = told["legal_type"] ?? known.legal_type;
            const isAnother =
              !isOne(now.registrant, wanted.registrant) || (isCanadian && legalType !== known.legal_type);
            // At these registries somebody else becomes the registrant in a way of its own.
            const isApart = isAnother && (isCanadian || isTraded(name));
            if (isApart) {
              yield* isCanadian
                ? modify(name, "cira_registrant", { ...wanted.registrant, legal_type: legalType })
                : tell("TRADE_DOMAIN", { domain: name, ...wanted.registrant, tld_data: dataOf(name, told) });
            }
            const changed = Array.filter(
              rolesOf(name),
              (role) => !(isApart && role === "registrant") && !isSame(now[role], wanted[role]),
            );
            if (Array.isReadonlyArrayNonEmpty(changed)) {
              const types = Array.map(changed, (role) => roleNames[role]);
              yield* tell("UPDATE_CONTACTS", {
                domain: name,
                types,
                contact_set: Record.filter(contactSet(wanted), (_, type) => Array.contains<string>(types, type)),
              });
            }
            const before = pipe(
              Schema.decodeUnknownOption(ToldBefore)(known.tld_data),
              Option.flatMap(Record.get(placeOf(name))),
              Option.getOrElse(() => Record.empty<string, string>()),
            );
            if (takesAnswers(name) && Record.some(told, (value, parameter) => before[parameter] !== value)) {
              yield* modify(name, "tld_data", { tld_data: dataOf(name, told) });
            }
          }),
        },
        verification: {
          get: Effect.fn("OpenSRS.verification.get")(function* (name) {
            const { registrant_verification_status: status } = yield* Effect.flatMap(
              run({ action: "GET_REGISTRANT_VERIFICATION_STATUS", attributes: { domain: name } }),
              attributesIn(Verified),
            );
            const { contact_set: people } = yield* Effect.flatMap(
              run({ action: "GET", attributes: { domain: name, type: "owner" } }),
              attributesIn(Owner),
            );
            const waiting = people.owner.status;
            return {
              // Of a registrant whom nobody has asked yet, it is not wanted.
              isVerified: status === "verified" ? true : status === "unverified" ? null : false,
              change:
                waiting === "pending_current_registrant"
                  ? { until: null, waitsFor: ["former"] }
                  : waiting === "pending_new_registrant"
                    ? { until: null, waitsFor: ["next"] }
                    : null,
            } satisfies Registrar.Verification;
          }),
          resend: (name) => tell("SEND_REGISTRANT_VERIFICATION_EMAIL", { domain: name }),
        },
        records: {
          get: Effect.fn("OpenSRS.records.get")(function* (name) {
            const zone = yield* zoneOf(name);
            if (Option.isNone(zone)) {
              // The first record makes the zone. A domain that is not there has none to come.
              const nameservers = nameserversOf(yield* details(name));
              return { isServed: Registrar.haveSame(nameservers, ownNameservers), records: [], others: [] };
            }
            const kept = keptIn(zone.value);
            return {
              isServed: zone.value.nameservers_ok === "1",
              records: Array.getSomes(Array.map(kept, Struct.get("record"))),
              others: Array.map(
                Array.filter(kept, ({ record }) => Option.isNone(record)),
                lineOf,
              ),
            };
          }),
          set: Effect.fn("OpenSRS.records.set")(function* (name, records: ReadonlyArray<Registrar.ZoneRecord>) {
            const zone = yield* zoneOf(name);
            // All of them are written anew at once, so that nothing is lost if one is refused.
            const all = yield* recordsOf(records, Option.match(zone, { onNone: () => [], onSome: keptIn }));
            if (Option.isNone(zone)) yield* account.begin(name);
            yield* tell("SET_DNS_ZONE", { domain: name, records: all });
          }),
        },
        idProtection: (name, isOn) => modify(name, "whois_privacy_state", { state: isOn ? "enable" : "disable" }),
        hosts: {
          list: hostsOf,
          put: Effect.fn("OpenSRS.hosts.put")(function* (domain, host) {
            const wanted = { domain, ...(yield* addressesOf(host)) };
            const addresses = Array.map(host.addresses, (one) =>
              Schema.is(Registrar.Ipv6)(one) ? Registrar.shortOf(one) : one,
            );
            const present = Array.findFirst(yield* hostsOf(domain), ({ name }) => name === host.name);
            if (Option.isSome(present) && Registrar.haveSame(present.value.addresses, addresses)) return;
            yield* tell(Option.isSome(present) ? "MODIFY" : "CREATE", wanted, { object: "NAMESERVER", domain });
          }),
          remove: Effect.fn("OpenSRS.hosts.remove")(function* (domain, name) {
            const present = Array.findFirst(yield* hostsOf(domain), (host) => host.name === name);
            if (Option.isNone(present)) return;
            const wanted = yield* addressesOf(present.value);
            yield* tell("DELETE", { domain, ...wanted }, { object: "NAMESERVER", domain });
          }),
        },
        release: (name, tag) =>
          modify(name, "change_ips_tag", { gaining_registrar_tag: tag, change_tag_all: 0, rsp_override: 1 }),
        recall: Effect.fn("OpenSRS.recall")(function* (name) {
          const { status } = yield* account.transferOf(name);
          if (status === "cancelled") return;
          yield* tell("CANCEL_TRANSFER", { domain: name, reseller: settings.username }, { object: "TRANSFER" });
        }),
        removal: (name) =>
          Effect.catchIf(tell("REVOKE", { domain: name }), Failure.isRefusal, (refusal) =>
            // The answer to an earlier call may have got lost.
            Effect.flatMap(
              Effect.catchIf(find(name), Failure.isRefusal, () => Effect.fail(refusal)),
              ({ status }) => (status === "cancelled" ? Effect.void : Effect.fail(refusal)),
            ),
          ),
        inventory: Effect.flatMap(today, (now) =>
          Registrar.everyPage((page) =>
            Effect.map(
              Effect.flatMap(
                run({
                  action: "GET_DOMAINS_BY_EXPIREDATE",
                  attributes: {
                    // From before those that have expired and may still be renewed, to after the longest time that there is.
                    exp_from: Domain.Days.addYears(now, -1),
                    exp_to: Domain.Days.addYears(now, 11),
                    limit: mostDomains,
                    page,
                  },
                }),
                attributesIn(Expiring),
              ),
              ({ exp_domains, total }) => ({
                some: Array.filterMap(several(exp_domains), ({ expiredate, name }) =>
                  Option.match(hostName(name), {
                    onNone: () => Result.failVoid,
                    onSome: (domain) =>
                      // The list does not say which are locked.
                      Result.succeed({
                        name: domain,
                        expiresOn: Option.getOrNull(dayIn(expiredate)),
                        isLocked: null,
                      }),
                  }),
                ),
                total,
              }),
            ),
          ),
        ),
        balance: Effect.flatMap(
          Effect.flatMap(run({ action: "GET_BALANCE" }), attributesIn(Funds)),
          ({ balance, hold_balance }) =>
            Option.match(Option.all([amountOf(balance), amountOf(hold_balance)]), {
              onNone: () => Failure.undocumented,
              // What is set aside for orders under way is as good as paid.
              onSome: ([all, held]) => Effect.succeed({ amount: BigDecimal.subtract(all, held), currency: usDollar }),
            }),
        ),
        suggestions: Effect.fn("OpenSRS.suggestions")(function* (words, extensions, most) {
          const tlds = Array.filter(extensions, (extension) => Array.contains<string>(proposing, extension));
          if (String.isEmpty(String.trim(words)) || Array.isReadonlyArrayEmpty(tlds)) return [];
          const { suggestion } = yield* Effect.flatMap(
            run({
              action: "NAME_SUGGEST",
              attributes: {
                searchstring: words,
                services: ["suggestion"],
                service_override: { suggestion: { tlds, maximum: Math.min(most, mostSuggestions) } },
              },
            }),
            attributesIn(Suggested),
          );
          return pipe(
            several(suggestion?.items),
            // One with a reason is a name that costs more.
            Array.filter(({ reason = "", status }) => status === "available" && reason === ""),
            Array.map(({ domain }) => hostName(domain)),
            Array.getSomes,
            Array.take(most),
          );
        }),
      };
    }),
});
