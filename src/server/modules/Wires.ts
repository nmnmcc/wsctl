/**
 * How drivers speak to a system that has a protocol of its own over TLS, such as a registry. A wire gives the bytes that the
 * driver asks for and takes those that it sends, and knows nothing of what they mean.
 */
import { Context, type Effect, Layer, type Scope } from "effect";

import { unanswered } from "#domain/Unanswered";

import type { Identity } from "./Http.ts";
import { type ModuleError, unreachable } from "./ModuleError.ts";

/** A server as the settings of a module have it. */
export interface Listener {
  /** Its name or its address. */
  readonly hostname: string;
  readonly port: number;
  /** What is shown to it, if it only lets in whom it knows by a certificate. */
  readonly identity: Identity | null;
  /**
   * The certificate in PEM of the authority that signs for it, if that is none that everybody trusts. It is trusted for this
   * connection, in place of all others.
   */
  readonly authority: string | null;
}

/** A connection. It is used by one at a time, and is of no use any more once something has failed. */
export interface Wire {
  /** Sends bytes, and ends after a minute at most. */
  readonly send: (bytes: Uint8Array) => Effect.Effect<void, ModuleError>;
  /**
   * Waits until so many bytes are there, for a minute at most, and answers them. More than 8 MiB at once are refused before any
   * of them is read, as often it is the other side that names the number.
   */
  readonly receive: (length: number) => Effect.Effect<Uint8Array, ModuleError>;
}

export class Wires extends Context.Service<
  Wires,
  {
    /**
     * Connects to a server, whose certificate has to be valid for its name, and stays connected as long as the scope lasts. It
     * goes only where wsctl lets addresses go that someone typed in.
     */
    readonly open: (listener: Listener) => Effect.Effect<Wire, ModuleError, Scope.Scope>;
  }
>()("wsctl/server/modules/Wires") {}

/** Servers that do not answer. */
export const none = Layer.succeed(
  Wires,
  Wires.of({ open: ({ hostname }) => unreachable(unanswered("disconnected", { host: hostname })) }),
);
