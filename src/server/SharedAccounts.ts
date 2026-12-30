/**
 * Accounts at panels for which several services of a customer stand, such as when staff have entered a website anew.
 * Such an account stays until the last of them has ended.
 */
import { and, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { Effect, Predicate } from "effect";

import type { ServerId } from "#domain/Ids";
import { isLiveService, LiveServiceStatus, OpenServiceStatus } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import type * as tables from "./database/schema/index.ts";
import { known } from "./Operation.ts";
import { panelOf } from "./plugins/Registry.ts";
import { ofService } from "./Reference.ts";

type Service = typeof tables.services.$inferSelect;

/** Whether the panel has an account for a service, as long as nobody has deleted it there. That of one that has ended can be kept. */
export const holdsAccount = ({ keptUntil, status }: Pick<Service, "keptUntil" | "status">): boolean =>
  isLiveService(status) || Predicate.isNotNull(keptUntil);

/** Whether the panel of a service knows its customer as one user, who gets into all that is theirs there. */
export const hasOneUser = Effect.fn("SharedAccounts.hasOneUser")(function* ({
  productId,
  serverId,
}: Pick<Service, "productId" | "serverId">) {
  if (Predicate.isNull(serverId) || Predicate.isNull(productId)) return false;
  const { read } = yield* Database;
  const product = yield* read.query.products.findFirst({ where: { id: productId }, columns: { module: true } });
  if (Predicate.isNullish(product?.module)) return false;
  return (yield* panelOf(product.module)).nature.oneUser;
});

/** The other services that a customer has with the same user at such a panel, whose password is that of each of them. */
export const ofSameUser = Effect.fn("SharedAccounts.ofSameUser")(function* (
  service: Pick<Service, "customerId" | "id" | "productId" | "serverId" | "username">,
) {
  const { customerId, id, serverId, username } = service;
  if (Predicate.isNull(serverId) || !(yield* hasOneUser(service))) return [];
  const { read } = yield* Database;
  return yield* read.query.services.findMany({
    columns: { id: true, password: true },
    where: {
      id: { ne: id },
      customerId,
      serverId,
      username,
      awaitsUser: false,
      status: { in: [...LiveServiceStatus.literals] },
    },
    orderBy: { id: "desc" },
  });
});

/**
 * All records of one server, as staff may have entered it twice. It counts by which name and at which port it is reached.
 * One without a port may be any at that name.
 */
export const recordsOf = Effect.fn("SharedAccounts.recordsOf")(function* (serverId: ServerId) {
  const { read } = yield* Database;
  const { hostname, port } = yield* known(
    read.query.servers.findFirst({ where: { id: serverId }, columns: { hostname: true, port: true } }),
  );
  return Predicate.isNull(port) ? { hostname } : { hostname, port: { OR: [{ eq: port }, { isNull: true as const }] } };
});

/** Whether any service stands for an account at a server, whosever it is and however it is there. */
export const isHeld = Effect.fn("SharedAccounts.isHeld")(function* (serverId: ServerId, username: string) {
  const { read } = yield* Database;
  const holder = yield* read.query.services.findFirst({
    columns: { id: true },
    where: {
      server: yield* recordsOf(serverId),
      username,
      OR: [{ status: { in: [...OpenServiceStatus.literals] } }, { keptUntil: { isNotNull: true } }],
    },
  });
  return holder !== undefined;
});

/** Another service that stands for the account that one has, for which that stays when this one ends. */
export const otherHolder = Effect.fn("SharedAccounts.otherHolder")(function* (
  service: Pick<Service, "domain" | "id" | "keptUntil" | "productId" | "serverId" | "status" | "username">,
) {
  const { domain, id, serverId, username } = service;
  if (!holdsAccount(service) || Predicate.isNull(serverId) || username === "") return undefined;
  const isOneUser = yield* hasOneUser(service);
  const { read } = yield* Database;
  return yield* read.query.services.findFirst({
    ...ofService,
    where: {
      RAW: (other) =>
        and(
          ne(other.id, id),
          eq(other.serverId, serverId),
          eq(other.username, username),
          // All websites of one user have the same name there. What is not set up yet has only that in common so far.
          isOneUser ? sql`${other.domain} is not distinct from ${domain}` : undefined,
          or(
            inArray(other.status, [...(isOneUser ? LiveServiceStatus : OpenServiceStatus).literals]),
            isNotNull(other.keptUntil),
          ),
        ) ?? sql`true`,
    },
    orderBy: { id: "asc" },
  });
});
