/** Services whose accounts somebody has taken to another server of the same panel, and what wsctl finds of them there. */
import { Array, Schema } from "effect";

import { Reason } from "./Errors.ts";
import { Leading } from "./Hosted.ts";
import { ServerId, ServiceId } from "./Ids.ts";
import { CustomerName, ServiceName } from "./Reference.ts";
import { ServerTrouble } from "./Servers.ts";
import { HostName } from "./Text.ts";
import { LiveServiceStatus } from "./Vocabulary.ts";

const ServerName = Schema.Struct({ id: ServerId, name: Schema.String });

/** A service with an account at the old server, and whether the other one has that as well. */
export const MovableService = Schema.Struct({
  service: ServiceName,
  customer: CustomerName,
  username: Schema.String,
  status: LiveServiceStatus,
  /** Where its domain led when wsctl looked the last time. Nothing if it has none, or nobody has looked yet. */
  leading: Schema.NullOr(Leading),
  /** Why the service cannot change its server. Nothing if the other one has its account. */
  hindrance: Schema.NullOr(Reason),
});
export type MovableService = typeof MovableService.Type;

/** What the other server says. */
export const MovesFound = Schema.TaggedUnion({
  Told: { to: ServerName, services: Schema.Array(MovableService) },
  Unanswered: { to: ServerName, hostname: HostName, trouble: ServerTrouble },
});
export type MovesFound = typeof MovesFound.Type;

export const ServerMoves = Schema.Struct({
  server: ServerName,
  /** The other servers of the same panel. */
  targets: Schema.Array(ServerName),
  /** What one of them has of the accounts. Nothing if none was asked. */
  found: Schema.NullOr(MovesFound),
});
export type ServerMoves = typeof ServerMoves.Type;

/** Gives services the server that has their accounts by now. */
export const ServerMove = Schema.Struct({
  toId: ServerId,
  services: Schema.UniqueArray(ServiceId).check(
    Schema.makeFilter((services: ReadonlyArray<ServiceId>) => Array.isReadonlyArrayNonEmpty(services), {
      expected: "a service",
      problem: { _tag: "TooFew", least: 1 },
    }),
  ),
  /**
   * Whether the customers get a mail with the new server and its address. Nobody gets one for a domain that is known to
   * lead to none of the company's servers.
   */
  isMailed: Schema.Boolean,
});
export type ServerMove = typeof ServerMove.Type;

/** What came of it. */
export const ServerMoveResult = Schema.Struct({
  moved: Schema.Int,
  /** The services that are where they were, and why. */
  left: Schema.Array(Schema.Struct({ service: ServiceName, ...Reason.fields })),
});
export type ServerMoveResult = typeof ServerMoveResult.Type;
