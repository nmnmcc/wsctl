/**
 * Whose the users of a panel are where a customer is one user, who gets into all that is theirs there. What wsctl has
 * noted decides it. The address of a user decides nothing that is noted: it stays when that of the account changes,
 * and may be that of another customer by then.
 */
import { and, eq } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import type { CustomerId, ServerId } from "#domain/Ids";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";

const { panelUsers } = tables;

/** The users at a server that are noted as those of a customer. */
export const of = Effect.fnUntraced(function* (serverId: ServerId, customerId: CustomerId) {
  const { read } = yield* Database;
  const noted = yield* read
    .select({ user: panelUsers.user })
    .from(panelUsers)
    .where(and(eq(panelUsers.serverId, serverId), eq(panelUsers.customerId, customerId)))
    .orderBy(panelUsers.user);
  return Array.map(noted, Struct.get("user"));
});

/**
 * How a driver has a user noted as that of a customer, which answers whether it is theirs: not if it is noted as
 * somebody else's. For whoever is no customer, such as staff who try a product, nothing is noted, and a user is theirs
 * if it is nobody's.
 */
export const claimFor = Effect.fnUntraced(function* (serverId: ServerId, customerId: CustomerId | null) {
  const { transaction } = yield* Database;
  return (user: string) =>
    transaction(
      Effect.gen(function* () {
        const writer = yield* Writer;
        if (customerId !== null) {
          yield* writer.insert(panelUsers).values({ serverId, user, customerId }).onConflictDoNothing();
        }
        const [noted] = yield* writer
          .select({ customerId: panelUsers.customerId })
          .from(panelUsers)
          .where(and(eq(panelUsers.serverId, serverId), eq(panelUsers.user, user)));
        return noted === undefined || noted.customerId === customerId;
      }),
    ).pipe(Effect.orDie);
});
