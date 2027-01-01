/**
 * Connections over which messages go both ways, as the screen of a machine needs one. They go where the other requests of
 * drivers go: to the server that is asked about, and else only where the rule admits.
 */
import { Context, type Effect, type Scope } from "effect";
import type { Socket } from "effect/socket/Socket";

import { type ModuleError, unreachable } from "./ModuleError.ts";
import type { Server } from "./Panel.ts";

/** What is said as a connection begins. */
export interface Beginning {
  readonly headers: Readonly<Record<string, string>>;
  /** What both sides can speak, of which the other side takes one. */
  readonly protocols: ReadonlyArray<string>;
}

/** Opens a connection to an address that begins with `wss://`, for as long as the scope lasts. */
export const Sockets = Context.Reference<{
  readonly open: (
    server: Pick<Server, "fingerprint" | "verified">,
    url: URL,
    beginning: Beginning,
  ) => Effect.Effect<Socket, ModuleError, Scope.Scope>;
}>("wsctl/server/modules/Sockets", {
  defaultValue: () => ({ open: () => unreachable("No other system can be reached from here.") }),
});
