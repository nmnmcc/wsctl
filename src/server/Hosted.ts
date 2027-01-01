/**
 * Domains as the internet sees them: where their names lead, whether that is
 * the server of their hosting service, and which certificate their websites
 * show. Each name is looked at once a day, in groups of a few, and what was
 * seen is kept until the next look.
 */
import { and, eq, inArray, isNotNull, isNull, ne, notExists, or, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, DateTime, Effect, Option, Order, pipe, Predicate, Schema, String, Struct } from "effect";
import * as Dns from "effect/net/Dns";
import * as NetAddress from "effect/net/NetAddress";

import { ListedName } from "#domain/Domains";
import { type DomainLook, type DomainSight, type HostedLook, type Leading, stateOf } from "#domain/Hosted";
import type { CustomerId, DomainId, ServiceId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import { LiveDomainStatus, OpenDomainStatus, RunningServiceStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { given } from "./database/Search.ts";
import { Jobs, mailCustomer } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { Certificates, missing } from "./modules/Certificates.ts";
import { NameServers, withoutDot } from "./modules/NameServers.ts";
import { Account, asked, audit, inquiry, Office, operation, withAccount } from "./Operation.ts";
import { wayIn } from "./PanelChoices.ts";
import { ofPayer, payerFrom } from "./Reference.ts";
import { isOfOwnNetwork } from "./security/Reach.ts";
import * as Taxes from "./Taxes.ts";

/** How many names a job looks at. A job that fails is tried again with no more than these. */
const group = 20;

/** So many addresses and name servers of one name are kept. */
const most = 20;

/** Has some names looked at, in groups. */
const orderLooks = Effect.fnUntraced(function* (names: ReadonlyArray<HostName>) {
  const jobs = yield* Jobs;
  yield* Effect.forEach(
    Array.chunksOf(Array.dedupe(names), group),
    (some) => jobs.offer({ _tag: "Look", names: some }),
    { discard: true },
  );
});

/** Those that run by themselves. An add-on has the name of its service, and nothing of its own to which that could lead. */
const byItself = { status: { in: [...RunningServiceStatus.literals] }, parentId: { isNull: true as const } };

/** The running hosting services that have a name. */
const hostedServices = Database.use(({ read }) =>
  read.query.services.findMany({
    where: { ...byItself, domain: { isNotNull: true } },
    columns: { id: true, domain: true },
    orderBy: { id: "asc" },
  }),
).pipe(Effect.map(Array.flatMap(({ domain, id }) => (Predicate.isNull(domain) ? [] : [{ id, name: domain }]))));

/** Whose names are looked at once a day: the running hosting services, and the registered domains. */
export const watched = Effect.all({
  hosted: hostedServices,
  registered: Database.use(({ read }) =>
    read.query.domains.findMany({
      where: { status: { in: [...LiveDomainStatus.literals] } },
      columns: { id: true, name: true },
      orderBy: { id: "asc" },
    }),
  ),
});

/** Forgets what was seen of services that ended, or that have no name now, and of names that nobody has here any more. */
const forget = Effect.gen(function* () {
  const writer = yield* Writer;
  const { domains, hostedLooks, looks, services } = tables;
  yield* writer.delete(hostedLooks).where(
    notExists(
      writer
        .select({ id: services.id })
        .from(services)
        .where(
          and(
            eq(services.id, hostedLooks.serviceId),
            inArray(services.status, RunningServiceStatus.literals),
            isNull(services.parentId),
            isNotNull(services.domain),
          ),
        ),
    ),
  );
  yield* writer.delete(looks).where(
    and(
      notExists(
        writer.select({ id: hostedLooks.serviceId }).from(hostedLooks).where(eq(hostedLooks.domain, looks.name)),
      ),
      notExists(
        writer
          .select({ id: domains.id })
          .from(domains)
          .where(and(eq(domains.name, looks.name), inArray(domains.status, LiveDomainStatus.literals))),
      ),
    ),
  );
});

/** Has the names of all running hosting services and of all registered domains looked at, and answers of how many. */
export const daily = Effect.gen(function* () {
  yield* forget;
  const { hosted, registered } = yield* watched;
  const all = [...hosted, ...registered];
  yield* orderLooks(Array.map(all, Struct.get("name")));
  return all.length;
}).pipe(Effect.withSpan("Hosted.daily"));

/** Has all names looked at now, as after a move of many websites. Once an hour is enough for that. */
export const lookAgain = Effect.gen(function* () {
  yield* Limits.allow(["hosted looks"], { limit: 1, window: "1 hour" });
  const { hosted, registered } = yield* watched;
  const names = Array.dedupe(Array.map([...hosted, ...registered], Struct.get("name")));
  yield* orderLooks(names);
  yield* audit({ _tag: "HostedLooksOrdered", names: names.length });
}).pipe(Effect.withSpan("Hosted.lookAgain"));

/** The records of one type that a name has. That it has none is an answer, too. */
export const recordsOf = <T extends Dns.RecordType>(name: string, type: T) =>
  Dns.Dns.use((dns) => dns.resolve(name, type)).pipe(
    Effect.catchIf(
      ({ reason }) => reason === "NotFound",
      () => Effect.succeed([]),
    ),
  );

/** Those of its records of a type that say an address. */
const addressesIn = (name: HostName, type: "A" | "AAAA") =>
  Effect.map(
    recordsOf(name, type),
    Array.map(({ address }) => NetAddress.formatIp(address)),
  );

/** The addresses of a name, those of IPv4 first. Nothing if nobody could tell. */
export const addressesOf = (name: HostName) =>
  Effect.all([addressesIn(name, "A"), addressesIn(name, "AAAA")], { concurrency: 2 }).pipe(
    Effect.map(Array.flatten),
    Effect.option,
  );

/**
 * What anyone may be told of some addresses. The resolver of the operator may know names of the network in which wsctl
 * runs, and whoever does not run that network learns nothing of it.
 */
const forStrangers = (addresses: ReadonlyArray<string>) =>
  Array.filter(addresses, (address) => !isOfOwnNetwork(address));

/** What was seen of a name, as its customer may be told it. */
const toldTo = <Seen extends { readonly addresses: ReadonlyArray<string> | null }>(seen: Seen) => ({
  ...seen,
  addresses: Predicate.isNull(seen.addresses) ? null : forStrangers(seen.addresses),
});

/** Its addresses of IPv4 alone, as anyone may be told them. */
export const ipv4Of = (name: HostName) => Effect.option(Effect.map(addressesIn(name, "A"), forStrangers));

/** The name servers of a name. Nothing if nobody could tell. */
export const nameserversOf = (name: HostName) =>
  recordsOf(name, "NS").pipe(
    Effect.map((records) => Array.filterMap(records, ({ host }) => Schema.decodeResult(HostName)(withoutDot(host)))),
    Effect.option,
  );

/** The servers that take the mail of a name, the preferred one first. Nothing if nobody could tell. */
const mailServersOf = (name: HostName) =>
  recordsOf(name, "MX").pipe(
    Effect.map((records) =>
      Array.isReadonlyArrayEmpty(records)
        ? [name]
        : pipe(
            Array.sortWith(records, Struct.get("priority"), Order.Number),
            Array.filterMap(({ exchange }) => Schema.decodeResult(HostName)(withoutDot(exchange))),
          ),
    ),
    Effect.option,
  );

/** So many servers of the mail of one name are looked at. The others only help out. */
const mostMailServers = 5;

/** Where the mail of a name goes: the addresses of the servers that take it. Nothing if nobody could tell of any. */
const mailAddresses = Effect.fnUntraced(function* (servers: ReadonlyArray<HostName>) {
  const known = yield* Effect.forEach(Array.take(servers, mostMailServers), addressesOf, { concurrency: 2 });
  const found = Array.getSomes(known);
  return found.length === 0 && known.length > 0 ? Option.none() : Option.some(Array.flatten(found));
});

/** Those of the name servers of a name that answer for it when they are asked themselves. */
const answeringOf = (name: HostName, nameservers: ReadonlyArray<HostName>) =>
  Effect.filter(
    nameservers,
    (server) =>
      NameServers.use(({ among }) => among([server])).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeed(false),
            onSome: (dns) => Effect.isSuccess(dns.resolve(name, "NS")),
          }),
        ),
        Effect.scoped,
        Effect.timeoutOption("10 seconds"),
        Effect.map(Option.getOrElse(() => false)),
      ),
    { concurrency: 4 },
  );

/** Where a name leads that has these addresses, if the server of its service has those, as far as they are known. */
export const leadingOf = (found: Option.Option<ReadonlyArray<string>>, own: ReadonlyArray<string>): Leading =>
  Option.match(found, {
    onNone: () => "unknown",
    onSome: (addresses) =>
      Array.isReadonlyArrayEmpty(addresses)
        ? "nowhere"
        : Array.isReadonlyArrayEmpty(own)
          ? "unknown"
          : Array.some(addresses, (address) => Array.contains(own, address))
            ? "here"
            : "elsewhere",
  });

interface Placed {
  readonly ip: string;
  readonly product: Pick<typeof tables.products.$inferSelect, "module" | "moduleSettings"> | null;
  readonly server: { readonly hostname: HostName; readonly ip: string } | null;
}

/**
 * The addresses by which a service is known: the one entered for it, and those of the server to which one gets: the one
 * entered, and those of its name.
 */
const ownOf = Effect.fnUntraced(function* ({ ip, ...placed }: Placed) {
  const server = yield* wayIn(placed);
  const found = Predicate.isNull(server) ? Option.none() : yield* addressesOf(server.hostname);
  return Array.filter([ip, server?.ip ?? "", ...Option.getOrElse(found, () => [])], String.isNonEmpty);
});

/** Tells the customer of a service once that the certificate of its website ends. */
const tellEnding = (serviceId: ServiceId, validUntil: DateTime.Utc) =>
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { customerId } = yield* asked(
      inquiry(read.query.services.findFirst({ where: { id: serviceId }, columns: { customerId: true } })),
    );
    yield* operation(
      withAccount(customerId)(
        Effect.gen(function* () {
          const writer = yield* Writer;
          const { hostedLooks } = tables;
          const untold = yield* writer
            .update(hostedLooks)
            .set({ toldOf: validUntil })
            .where(
              and(
                eq(hostedLooks.serviceId, serviceId),
                or(isNull(hostedLooks.toldOf), ne(hostedLooks.toldOf, validUntil)),
              ),
            )
            .returning({ id: hostedLooks.serviceId });
          if (Array.isReadonlyArrayNonEmpty(untold))
            yield* mailCustomer(customerId, { _tag: "CertificateEnding", serviceId, validUntil });
        }),
      ),
    );
  });

/**
 * Looks at a name, and keeps what was seen of it, and whether it leads to the
 * servers of the services that have it. The servers that are asked are those
 * of customers and may never answer, so no transaction waits for them.
 */
const lookAt = Effect.fnUntraced(function* (name: HostName) {
  const services = yield* inquiry(
    Database.use(({ read }) =>
      read.query.services.findMany({
        where: { ...byItself, domain: name },
        columns: { id: true, ip: true },
        with: {
          product: { columns: { module: true, moduleSettings: true } },
          server: { columns: { hostname: true, ip: true } },
        },
        orderBy: { id: "asc" },
      }),
    ),
  );
  const [found, nameservers, mailServers] = yield* Effect.all(
    [
      addressesOf(name),
      Effect.map(nameserversOf(name), Option.map(Array.take(most))),
      Effect.map(mailServersOf(name), Option.map(Array.take(most))),
    ],
    { concurrency: 3 },
  );
  const answering = yield* Effect.transposeOption(Option.map(nameservers, (all) => answeringOf(name, all)));
  const certificates = yield* Certificates;
  const certificate = yield* Option.match(Option.flatMap(found, Array.head), {
    onNone: () => Effect.succeed(missing("no_address")),
    onSome: (address) => certificates.read(name, address),
  });
  const taking = yield* Effect.map(Effect.transposeOption(Option.map(mailServers, mailAddresses)), Option.flatten);
  const leads = yield* Effect.forEach(services, ({ id: serviceId, ...placed }) =>
    Effect.map(ownOf(placed), (own) => ({
      serviceId,
      domain: name,
      leading: leadingOf(found, own),
      mailLeading: leadingOf(taking, own),
    })),
  );
  const now = yield* DateTime.now;
  const look = {
    name,
    checkedAt: now,
    addresses: Option.getOrNull(Option.map(found, Array.take(most))),
    nameservers: Option.getOrNull(nameservers),
    answering: Option.getOrNull(answering),
    mailServers: Option.getOrNull(mailServers),
    certificate,
    certificateState: stateOf(certificate, now),
  };
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { hostedLooks, looks } = tables;
      yield* writer.insert(looks).values(look).onConflictDoUpdate({ target: looks.name, set: look });
      yield* Effect.forEach(
        leads,
        (lead) =>
          writer.insert(hostedLooks).values(lead).onConflictDoUpdate({ target: hostedLooks.serviceId, set: lead }),
        { discard: true },
      );
    }),
  );
  // A website that is elsewhere on purpose has its certificate from there.
  if (certificate._tag === "Shown" && look.certificateState === "expiring")
    yield* Effect.forEach(
      Array.filter(leads, ({ leading }) => leading === "here"),
      ({ serviceId }) => tellEnding(serviceId, certificate.validUntil),
      { discard: true },
    );
});

/** Looks at some names, a few at once. */
export const look = (names: ReadonlyArray<HostName>) =>
  Effect.forEach(names, lookAt, { concurrency: 4, discard: true });

const lookOfService = (serviceId: ServiceId) =>
  Database.use(({ read }) =>
    read.query.hostedLooks.findFirst({ where: { serviceId }, columns: { toldOf: false }, with: { look: true } }),
  ).pipe(
    Effect.map((found): HostedLook | null => {
      if (found === undefined) return null;
      const { look: seen, ...hosted } = found;
      return { ...hosted, ...Struct.omit(seen, ["name"]) };
    }),
  );

/** What was seen of the domain that a service of the account has now, if it was looked at. */
export const ofService = Effect.fn("Hosted.ofService")(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { domain } = yield* asked(
    read.query.services.findFirst({ where: { id: serviceId, customerId: customer.id }, columns: { domain: true } }),
  );
  const seen = yield* lookOfService(serviceId);
  return seen?.domain === domain ? toldTo(seen) : null;
});

/** Looks at the domain of a running service at once, for a customer who has just changed where it leads. */
export const lookFor = Effect.fn("Hosted.lookFor")(function* (customerId: CustomerId, id: ServiceId) {
  const { read } = yield* Database;
  const { settings } = yield* inquiry(Office);
  if (!settings.lookAtDomains) return yield* refuse("module_unavailable");
  const { domain } = yield* inquiry(
    asked(
      read.query.services.findFirst({
        where: { ...byItself, id, customerId, domain: { isNotNull: true } },
        columns: { domain: true },
      }),
    ),
  );
  return yield* look(Array.fromNullishOr(domain));
});

/** Looks at a domain at once, for staff who have just had something changed about it. */
export const lookAtDomain = Effect.fn("Hosted.lookAtDomain")(function* (id: DomainId) {
  const { read } = yield* Database;
  const { settings } = yield* inquiry(Office);
  if (!settings.lookAtDomains) return yield* refuse("module_unavailable");
  const { name } = yield* inquiry(
    asked(
      read.query.domains.findFirst({
        where: { id, status: { in: [...LiveDomainStatus.literals] } },
        columns: { name: true },
      }),
    ),
  );
  yield* Limits.allow(["look at domain", id], { limit: 10, window: "10 minutes" });
  return yield* look([name]);
});

/** What was seen of the domain of any service, for staff. */
export const staffOfService = Effect.fn("Hosted.staffOfService")(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  yield* asked(read.query.services.findFirst({ where: { id: serviceId }, columns: { id: true } }));
  return yield* lookOfService(serviceId);
});

/** What was seen of a domain, if it was looked at. With a customer, only of one that is theirs. */
const lookOfDomain = Effect.fnUntraced(function* (id: DomainId, customer?: CustomerId) {
  const { read } = yield* Database;
  const { customerId, name } = yield* asked(
    read.query.domains.findFirst({
      where: { id, customerId: given(customer) },
      columns: { name: true, customerId: true },
    }),
  );
  const seen = yield* read.query.looks.findFirst({ where: { name }, columns: { name: false } });
  if (seen === undefined) return null;
  const hosting = yield* read.query.hostedLooks.findFirst({
    where: { domain: name, service: { customerId } },
    columns: { leading: true, mailLeading: true },
    orderBy: { serviceId: "desc" },
  });
  return {
    ...seen,
    leading: hosting?.leading ?? null,
    mailLeading: hosting?.mailLeading ?? null,
  } satisfies DomainLook;
});

/** What was seen of a domain of the account, if it was looked at. */
export const ofDomain = Effect.fn("Hosted.ofDomain")(function* (id: DomainId) {
  const { customer } = yield* Account;
  const seen = yield* lookOfDomain(id, customer.id);
  return seen === null ? null : toldTo(seen);
});

/** Something of the newest hosting service that the customer of a domain has for it, as it was looked at last. */
const ofHosting = (what: SQL) => {
  const { domains, hostedLooks, servers, services } = tables;
  return sql`(select ${what} from ${hostedLooks}
    join ${services} on ${services.id} = ${hostedLooks.serviceId}
    left join ${servers} on ${servers.id} = ${services.serverId}
    where ${hostedLooks.domain} = ${domains.name} and ${services.customerId} = ${domains.customerId}
    order by ${hostedLooks.serviceId} desc limit 1)`;
};

/** The servers by their addresses: the one that was entered, and those to which the names of their services lead. */
const led = alias(tables.looks, "led");
const addressed = sql`(select ${tables.servers.name} as name, ${tables.servers.ip} as address
  from ${tables.servers} where ${tables.servers.ip} <> ''
  union select ${tables.servers.name}, jsonb_array_elements_text(${led.addresses}) from ${tables.hostedLooks}
  join ${tables.looks} as led on ${led.name} = ${tables.hostedLooks.domain}
  join ${tables.services} on ${tables.services.id} = ${tables.hostedLooks.serviceId}
  join ${tables.servers} on ${tables.servers.id} = ${tables.services.serverId}
  where ${tables.hostedLooks.leading} = 'here')`;

/**
 * Where the name of a domain leads that was looked at. Many a domain has no hosting service of its name and still a
 * website in one of another name, so without a service every server from here is the right one.
 */
const leadingOfDomain = sql<Leading>`coalesce(${ofHosting(sql`${tables.hostedLooks.leading}::text`)}, case
  when ${tables.looks.addresses} is null then 'unknown'
  when jsonb_array_length(${tables.looks.addresses}) = 0 then 'nowhere'
  when ${tables.looks.addresses} ?| array(select address from ${addressed} as own) then 'here'
  else 'elsewhere' end)`;

/** Whoever had a domain before does not learn, and is not asked, where its name leads now. */
const isStillHere = inArray(tables.domains.status, LiveDomainStatus.literals);

/** Whether something is true of a domain or of the name of a service, as it was looked at last. */
const seen = (inDomain: SQL | undefined, inService: SQL) => {
  const { domains, hostedLooks, looks, services } = tables;
  return {
    domain: and(isStillHere, sql`exists (select from ${looks} where ${looks.name} = ${domains.name} and ${inDomain})`),
    service: sql`exists (select from ${hostedLooks} join ${looks} on ${looks.name} = ${hostedLooks.domain}
      where ${hostedLooks.serviceId} = ${services.id} and ${hostedLooks.domain} = ${services.domain} and ${inService})`,
  };
};

/** Whether a name leads to another server than that of its hosting service here. */
export const isElsewhere = seen(
  sql`${leadingOfDomain} = 'elsewhere'`,
  sql`${tables.hostedLooks.leading} = 'elsewhere'`,
);

const needsCare = sql`${tables.looks.certificateState} <> 'valid'`;

/** Whether the website of a hosting service has a certificate that somebody has to do something about. */
export const isUnsafe = seen(and(isNotNull(ofHosting(sql`${tables.hostedLooks.leading}`)), needsCare), needsCare);

/** What a list says of a look. */
const sightOf = (
  leading: Leading,
  server: string | null,
  { certificate, certificateState }: Pick<typeof tables.looks.$inferSelect, "certificate" | "certificateState">,
): DomainSight => ({
  leading,
  server,
  certificateState,
  validUntil: certificate._tag === "Shown" ? certificate.validUntil : null,
});

/** What was seen of some domains, as far as they are here and were looked at. */
export const sightsOf = Effect.fn("Hosted.sightsOf")(function* (ids: ReadonlyArray<DomainId>) {
  const { read } = yield* Database;
  const { domains, looks, servers } = tables;
  const found = yield* read
    .select({
      id: domains.id,
      leading: leadingOfDomain,
      server: sql<string | null>`coalesce(${ofHosting(sql`${servers.name}`)},
        (select name from ${addressed} as own where ${looks.addresses} ? address order by name limit 1))`,
      certificate: looks.certificate,
      certificateState: looks.certificateState,
    })
    .from(domains)
    .innerJoin(looks, eq(looks.name, domains.name))
    .where(and(inArray(domains.id, ids), isStillHere));
  return Array.map(found, ({ id, leading, server, ...rest }) => ({ id, sight: sightOf(leading, server, rest) }));
});

/** A name and all that are above it, of which somebody may have registered any one here. */
const withThoseAbove = (name: SQLWrapper) => sql`array(select array_to_string(labels[place:], '.')
  from string_to_array(${name}, '.') as labels, generate_subscripts(labels, 1) as place)`;

const newer = alias(tables.services, "newer");

/** Whether a service runs that is no add-on of another one, under a name that its customer has brought. */
const isHosting = (service: typeof newer | typeof tables.services) =>
  and(
    inArray(service.status, RunningServiceStatus.literals),
    isNull(service.parentId),
    isNotNull(service.domain),
    eq(service.isTemporaryDomain, false),
  );

/**
 * Whether the name of a service is registered elsewhere. Of several services of a customer that have the same name the
 * newest stands for all.
 */
export const isExternal = and(
  isHosting(tables.services),
  sql`not exists (select from ${tables.services} as newer where ${newer.customerId} = ${tables.services.customerId}
    and ${newer.domain} = ${tables.services.domain} and ${newer.id} > ${tables.services.id} and ${isHosting(newer)})`,
  sql`not exists (select from ${tables.domains}
    where ${tables.domains.name} = any(${withThoseAbove(tables.services.domain)})
    and ${inArray(tables.domains.status, OpenDomainStatus.literals)})`,
);

/** The names of some services that are registered elsewhere, with whose they are and what was seen of them. */
export const externals = Effect.fn("Hosted.externals")(function* (ids: ReadonlyArray<ServiceId>) {
  const { read } = yield* Database;
  const taxation = yield* Taxes.now;
  const found = yield* read.query.services.findMany({
    where: { id: { in: [...ids] } },
    columns: { id: true, domain: true },
    with: { customer: ofPayer, server: { columns: { name: true } }, look: { with: { look: true } } },
  });
  return Array.flatMap(found, ({ customer, domain: name, id, look: hosted, server }) =>
    Predicate.isNull(name)
      ? []
      : [
          ListedName.cases.External.make({
            id,
            name,
            customer: payerFrom(customer, taxation).customer,
            sight: hosted?.domain === name ? sightOf(hosted.leading, server?.name ?? null, hosted.look) : null,
          }),
        ],
  );
});

/** What was seen of any domain, for staff. */
export const staffOfDomain = Effect.fn("Hosted.staffOfDomain")((id: DomainId) => lookOfDomain(id));
