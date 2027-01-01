/** What the packages hold that products are set up with, as the panels of the servers last told. */
import { and, eq, inArray, isNotNull, or, type SQLWrapper } from "drizzle-orm";
import { Array, Effect, Option, pipe, Predicate, Record, Schema, Struct } from "effect";

import type { ProductGroupId, ProductId, ServerId } from "#domain/Ids";
import { leastOf, type PackageLimits, type PackageServer, type PanelPackage } from "#domain/Packages";
import { OpenServiceStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import type * as tables from "./database/schema/index.ts";
import { serverPackages, services } from "./database/schema/index.ts";
import { askAccounts } from "./Jobs.ts";
import * as Modules from "./Modules.ts";
import { panelOf } from "./plugins/Registry.ts";

const Stored = Schema.Record(Schema.String, Schema.Unknown);

/** The package that a product names, if its panel has packages. */
export const packageOf = (setting: string | null, settings: unknown): string =>
  pipe(
    Option.fromNullishOr(setting),
    Option.flatMap((key) =>
      Option.flatMap(Schema.decodeUnknownOption(Stored)(settings), (stored) => Option.fromNullishOr(stored[key])),
    ),
    Option.filter(Predicate.isString),
    Option.getOrElse(() => ""),
  );

/** Keeps what the panel of a server tells of its packages, and forgets those that it has no more. */
export const keep = Effect.fn("PanelPackages.keep")(function* (
  serverId: ServerId,
  packages: ReadonlyArray<PanelPackage>,
) {
  const writer = yield* Writer;
  yield* writer.delete(serverPackages).where(eq(serverPackages.serverId, serverId));
  if (packages.length > 0) {
    yield* writer.insert(serverPackages).values(Array.map(packages, (one) => ({ serverId, ...one })));
  }
});

/** Whether a service has an account at its server, or is to get one. What is kept of one that has ended takes room as well. */
export const hasAccount = or(inArray(services.status, OpenServiceStatus.literals), isNotNull(services.keptUntil));

/** How many services a server has, of which each takes some of its room. */
export const accountsAt = (read: Database["Service"]["read"], serverId: SQLWrapper) =>
  read.$count(services, and(eq(services.serverId, serverId), hasAccount));

/** What takes the room of a server besides the services here, for `roomOf`. */
export const room = {
  comparison: { columns: { others: true } },
  vitals: { columns: { storage: true } },
} as const;

/** The same as it is counted: a server that was never asked for its accounts, or whose panel lists none, tells of no others. */
export const othersIn = (comparison: { readonly others: number } | null): number => comparison?.others ?? 0;

/** The servers on which something can be set up, each with how full it is and what it last told of its packages. */
export const all = Effect.gen(function* () {
  const { read } = yield* Database;
  const panels = Array.filter(yield* Modules.panelList, Struct.get("enabled"));
  const found = yield* read.query.servers.findMany({
    where: { module: { in: Array.map(panels, Struct.get("name")) }, disabled: false },
    columns: { id: true, name: true, module: true, groupName: true, maxAccounts: true },
    extras: {
      accounts: ({ id }) => accountsAt(read, id),
    },
    with: {
      comparison: room.comparison,
      packages: { columns: { name: true, limits: true }, orderBy: { name: "asc" } },
    },
    orderBy: { name: "asc", id: "asc" },
  });
  return Array.map(found, ({ comparison, ...server }): PackageServer => ({
    ...server,
    others: othersIn(comparison),
  }));
}).pipe(Effect.withSpan("PanelPackages.all"));

/**
 * The products of some sections, or all of them, that have an account at a panel: each with the name of its package, which
 * is empty if it has none, and with the servers that can have it.
 */
export const setUp = Effect.fn("PanelPackages.setUp")(function* (groupIds: ReadonlyArray<ProductGroupId> | null) {
  const { read } = yield* Database;
  const products = yield* read.query.products.findMany({
    where: { ...(groupIds === null ? {} : { groupId: { in: [...groupIds] } }), module: { isNotNull: true } },
    columns: { id: true, module: true, moduleSettings: true, serverGroup: true },
  });
  const modules = Array.dedupe(Array.filter(Array.map(products, Struct.get("module")), Predicate.isNotNull));
  const settings = new Map(
    yield* Effect.forEach(modules, (module) =>
      Effect.map(panelOf(module), ({ nature }) => [module, nature.plan] as const),
    ),
  );
  const servers = yield* read.query.servers.findMany({
    where: { module: { in: modules }, disabled: false },
    columns: { id: true, name: true, module: true, groupName: true },
    orderBy: { name: "asc", id: "asc" },
  });
  return Array.map(products, ({ id, module, moduleSettings, serverGroup }) => ({
    id,
    name: module === null ? "" : packageOf(settings.get(module) ?? null, moduleSettings),
    servers: Array.map(
      Array.filter(
        servers,
        (server) => server.module === module && (serverGroup === "" || server.groupName === serverGroup),
      ),
      Struct.pick(["id", "name"]),
    ),
  }));
});

/**
 * What the packages of the products of some sections hold, as far as it is known. Where servers have different packages of
 * one name, it is the least that a customer can get.
 */
export const inGroups = Effect.fn("PanelPackages.inGroups")(function* (groupIds: ReadonlyArray<ProductGroupId>) {
  const { read } = yield* Database;
  const products = yield* setUp(groupIds);
  const told = yield* read.query.serverPackages.findMany({
    where: { name: { in: Array.map(products, Struct.get("name")) } },
  });
  return Record.fromEntries(
    Array.flatMap(products, ({ id, name, servers }) => {
      const limits = pipe(
        told,
        Array.filter((one) => one.name === name && Array.some(servers, (server) => server.id === one.serverId)),
        Array.map(Struct.get("limits")),
      );
      return Array.isReadonlyArrayNonEmpty(limits) ? [[id, leastOf(limits)] as const] : [];
    }),
  ) satisfies Record<ProductId, PackageLimits>;
});

/** What a product is set up with. */
type SetUp = Pick<typeof tables.products.$inferSelect, "id" | "module" | "moduleSettings">;

/** How many megabytes the packages of some products have at a server, as far as its panel told. One without a limit is left out. */
export const spaceAt = Effect.fn("PanelPackages.spaceAt")(function* (
  serverId: ServerId,
  products: ReadonlyArray<SetUp>,
) {
  const { read } = yield* Database;
  const server = yield* read.query.servers.findFirst({
    where: { id: serverId },
    columns: { module: true },
    with: { packages: { columns: { name: true, limits: true } } },
  });
  if (server === undefined) return {};
  const { nature } = yield* panelOf(server.module);
  return Record.fromEntries(
    Array.flatMap(products, ({ id, module, moduleSettings }) => {
      const name = module === server.module ? packageOf(nature.plan, moduleSettings) : "";
      return Array.flatMap(server.packages, ({ limits: { disk }, ...one }) =>
        name !== "" && one.name === name && Predicate.isNotNullish(disk) ? [[id, disk] as const] : [],
      );
    }),
  ) satisfies Record<ProductId, number>;
});

/** Has the servers asked that did not tell yet what the packages of a section hold. */
export const ask = Effect.fn("PanelPackages.ask")(function* (groupId: ProductGroupId) {
  const known = yield* inGroups([groupId]);
  const unknown = Array.filter(yield* setUp([groupId]), ({ id, name }) => name !== "" && !Record.has(known, id));
  const servers = Array.map(Array.flatMap(unknown, Struct.get("servers")), Struct.get("id"));
  yield* Effect.forEach(Array.dedupe(servers), askAccounts, { discard: true });
});
