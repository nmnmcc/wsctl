/** Which of the operator's name servers a domain is led to, as long as nobody names others for it. */
import { eq } from "drizzle-orm";
import { Array, Effect, Equal, HashSet, Option, Predicate } from "effect";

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

type Domain = Pick<typeof domains.$inferSelect, "customerId" | "extension" | "name">;

/** The services that a customer has below the name of a domain, the latest first. */
const hostingsOf = Effect.fnUntraced(function* ({ customerId, name }: Domain) {
  const { read } = yield* Database;
  return yield* read.query.services.findMany({
    columns: { status: true },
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

/** Leads a domain that was ordered with its hosting there, once both are there, unless somebody has led it elsewhere. */
export const follow = Effect.fn("OwnNameservers.follow")(function* ({
  customerId,
  name,
}: Pick<typeof domains.$inferSelect, "customerId" | "name">) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const domain = yield* read.query.domains.findFirst({
    columns: { id: true, customerId: true, extension: true, name: true, nameservers: true },
    where: { customerId, name, awaitsHosting: true, status: { in: [...LiveDomainStatus.literals] } },
  });
  if (domain === undefined || !Array.some(yield* hostingsOf(domain), isLive)) return;
  const nameservers = yield* ofDomain(domain);
  const isThere = Equal.equals(HashSet.fromIterable(nameservers), HashSet.fromIterable(domain.nameservers));
  const isLed = isThere || Array.isReadonlyArrayEmpty(nameservers);
  yield* writer
    .update(domains)
    .set({ awaitsHosting: false, ...(isLed ? {} : { nameservers }) })
    .where(eq(domains.id, domain.id));
  if (!isLed) yield* registrar(domain.id, "nameservers");
});
