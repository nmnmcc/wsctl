/** What others have to know of the moves of accounts to other servers. */
import { and, eq, isNotNull, or } from "drizzle-orm";
import { Effect } from "effect";

import type { ServerId, ServiceId } from "#domain/Ids";

import { Database, Writer } from "./database/Database.ts";
import { relocations } from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";

/**
 * Refuses while another server gets the account of one of some services. What is done to it then is done at the server that
 * it is leaving, and would be lost.
 */
export const requireAtRest = Effect.fn("RelocationRecords.requireAtRest")(function* (ids: ReadonlyArray<ServiceId>) {
  const { read } = yield* Database;
  const moving = yield* read.query.relocations.findFirst({
    columns: { serviceId: true },
    where: { serviceId: { in: [...ids] }, step: { in: ["fetching", "stopping"] } },
  });
  yield* moving === undefined ? Effect.void : refuse("action_in_progress");
});

/** Forgets the moves of a service, or from and to a server, that are over. Of the others something is still to be done. */
export const forget = Effect.fn("RelocationRecords.forget")(function* (
  of: { readonly serviceId: ServiceId } | { readonly serverId: ServerId },
) {
  const writer = yield* Writer;
  yield* writer
    .delete(relocations)
    .where(
      and(
        isNotNull(relocations.endedAt),
        "serviceId" in of
          ? eq(relocations.serviceId, of.serviceId)
          : or(eq(relocations.fromId, of.serverId), eq(relocations.toId, of.serverId)),
      ),
    );
});
