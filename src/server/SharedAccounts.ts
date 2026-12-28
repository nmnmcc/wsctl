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

/**
 * Whether any service stands for an account at a server, whosever it is and however it is there. Staff may have entered the
 * same server twice, so that it counts by which name it is reached.
 */
export const isHeld = Effect.fn("SharedAccounts.isHeld")(function* (serverId: ServerId, username: string) {
  const { read } = yield* Database;
  const { hostname } = yield* known(
    read.query.servers.findFirst({ where: { id: serverId }, columns: { hostname: true } }),
  );
  const holder = yield* read.query.services.findFirst({
    columns: { id: true },
    where: {
      server: { hostname },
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
  const { domain, id, keptUntil, serverId, status, username } = service;
  const hasAccount = isLiveService(status) || Predicate.isNotNull(keptUntil);
  if (!hasAccount || Predicate.isNull(serverId) || username === "") return undefined;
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
