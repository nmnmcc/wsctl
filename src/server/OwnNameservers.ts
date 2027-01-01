/** Which of the operator's name servers a domain is led to, as long as nobody names others for it. */
import { eq } from "drizzle-orm";
import { Array, Effect, Equal, HashSet, Option, Predicate } from "effect";

import type { DomainId, ServiceId } from "#domain/Ids";
import type { HostName } from "#domain/Text";
import { isLiveService, LiveDomainStatus, LiveServiceStatus, type ServiceStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import { domains } from "./database/schema/index.ts";
import { registrar } from "./Jobs.ts";
import { Office } from "./Operation.ts";
import * as Servers from "./Servers.ts";

type Hosts = ReadonlyArray<HostName>;

export interface Named {
  readonly nameservers: Hosts;
}

const firstOf = (all: ReadonlyArray<Hosts>): Hosts =>
  Option.getOrElse(Array.findFirst(all, Array.isReadonlyArrayNonEmpty), Array.empty);

/** What all of them say alike, as nobody knows yet which of them it will be. */
export const shared = <A>(all: ReadonlyArray<ReadonlyArray<A>>): ReadonlyArray<A> => {
  const [one = [], ...others] = Array.dedupe(all);
  return Array.isReadonlyArrayEmpty(others) ? one : [];
};

/** Those of a product or a server, of which the product knows better. */
export const ofAccount = (product: Named | null | undefined, server: Named | null | undefined): Hosts =>
  firstOf([product?.nameservers ?? [], server?.nameservers ?? []]);

/** Those of an account that is still to be made at one of some servers. Nothing if it depends on which that will be. */
export const ofNextAccount = (product: Named, servers: ReadonlyArray<Named>, usual: Hosts): Hosts =>
  Array.isReadonlyArrayEmpty(servers)
    ? firstOf([product.nameservers, usual])
    : shared(Array.map(servers, (server) => firstOf([ofAccount(product, server), usual])));

/** Every one of the operator, whatever it is for. */
export const all = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const columns = { nameservers: true } as const;
  const named = yield* Effect.all([
    read.query.tlds.findMany({ columns }),
    read.query.products.findMany({ columns }),
    read.query.servers.findMany({ columns }),
  ]);
  return HashSet.fromIterable([
    ...settings.nameservers,
    ...Array.flatMap(Array.flatten(named), ({ nameservers }) => nameservers),
  ]);
}).pipe(Effect.withSpan("OwnNameservers.all"));

export type Domain = Pick<typeof domains.$inferSelect, "customerId" | "extension" | "name">;

/** The services that a customer has below the name of a domain, the latest first. */
export const hostingsOf = Effect.fnUntraced(function* ({ customerId, name }: Domain) {
  const { read } = yield* Database;
  return yield* read.query.services.findMany({
    columns: { id: true, status: true },
    where: { customerId, domain: name, status: { in: ["pending", ...LiveServiceStatus.literals] } },
    with: {
      product: { columns: { module: true, nameservers: true, serverGroup: true } },
      server: { columns: { nameservers: true } },
    },
    orderBy: { id: "desc" },
  });
});

const isLive = ({ status }: { readonly status: ServiceStatus }) => isLiveService(status);

/** Those of the hosting that a domain has, or else of its extension, of the hosting that it gets, and of the settings. */
export const ofDomain = Effect.fn("OwnNameservers.ofDomain")(function* (domain: Domain) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const extension = yield* read.query.tlds.findFirst({
    columns: { nameservers: true },
    where: { tld: domain.extension },
  });
  const ofExtension = extension?.nameservers ?? [];
  const usual = firstOf([ofExtension, settings.nameservers]);
  const hostings = yield* hostingsOf(domain);
  const planned = yield* Effect.forEach(Array.filter(hostings, Predicate.not(isLive)), ({ product }) =>
    Predicate.isNull(product)
      ? Effect.succeed(usual)
      : Effect.map(Servers.openFor(product), (servers) => ofNextAccount(product, servers, usual)),
  );
  return firstOf([
    ...Array.map(Array.filter(hostings, isLive), ({ product, server }) => ofAccount(product, server)),
    // Some registries ask name servers whether they answer for a domain, and those of its hosting do so only once it is there.
    ofExtension,
    ...planned,
    settings.nameservers,
  ]);
});

/** Those of the hosting that a domain was ordered with, as long as both are the same customer's and have one name. */
const ofHosting = Effect.fnUntraced(function* (domain: typeof domains.$inferSelect) {
  const { customerId, hostingId, name } = domain;
  if (Predicate.isNull(hostingId)) return Option.none<Hosts>();
  const { read } = yield* Database;
  const hosting = yield* read.query.services.findFirst({
    columns: {},
    where: { id: hostingId, customerId, domain: name, status: { in: [...LiveServiceStatus.literals] } },
    with: { product: { columns: { nameservers: true } }, server: { columns: { nameservers: true } } },
  });
  if (hosting === undefined) return Option.none<Hosts>();
  const own = ofAccount(hosting.product, hosting.server);
  return Option.some(Array.isReadonlyArrayEmpty(own) ? yield* ofDomain(domain) : own);
});

/**
 * Where a registrar is to lead a domain, and nothing if to its own name servers. Its record says where the domain leads,
 * which the registrar is asked again and again, so what is still to be done is worked out from what is wanted.
 */
export const wanted = Effect.fn("OwnNameservers.wanted")(function* (domain: typeof domains.$inferSelect) {
  return domain.arrival.nameservers ?? Option.getOrElse(yield* ofHosting(domain), () => domain.nameservers);
});

/** Leads a domain that was ordered with its hosting there, once both are there, unless somebody has led it elsewhere. */
export const follow = Effect.fn("OwnNameservers.follow")(function* (
  which: { readonly hostingId: ServiceId } | { readonly id: DomainId },
) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const domain = yield* read.query.domains.findFirst({
    where: { ...which, status: { in: [...LiveDomainStatus.literals] } },
  });
  if (domain === undefined) return;
  const hosts = yield* ofHosting(domain);
  if (Option.isNone(hosts)) return;
  const nameservers = hosts.value;
  const isThere = Equal.equals(HashSet.fromIterable(nameservers), HashSet.fromIterable(domain.nameservers));
  const isLed = isThere || Array.isReadonlyArrayEmpty(nameservers);
  // Where no registrar does it, staff read on its record where they have to lead it.
  if (isLed || Predicate.isNull(domain.registrar)) {
    yield* writer
      .update(domains)
      .set({ hostingId: null, ...(isLed ? {} : { nameservers }) })
      .where(eq(domains.id, domain.id));
  }
  if (!isLed) yield* registrar(domain.id, "nameservers");
});
