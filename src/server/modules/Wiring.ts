/** The wires that drivers speak over, on the network. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect cannot say whether a text is a certificate.
import { X509Certificate } from "node:crypto";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- What is trusted for one connection is a context of Node.js.
import { createSecureContext } from "node:tls";

import * as NodeSocket from "@effect/platform-node/NodeSocket";
import { Array, Effect, Exit, Layer, Ref, Result } from "effect";
import { NetAddress } from "effect/net";
import { Socket } from "effect/socket";

import { unanswered } from "#domain/Unanswered";

import { leaving } from "../database/Changes.ts";
import { calls, measured } from "../Measures.ts";
import * as Outages from "../Outages.ts";
import { hindranceOfHost, Reach } from "../security/Reach.ts";
import { barring, lookingUp } from "./Guard.ts";
import { failureAt } from "./Http.ts";
import { type ModuleError, refused, unreachable } from "./ModuleError.ts";
import { shownBy } from "./Undici.ts";
import { type Listener, type Wire, Wires } from "./Wires.ts";

/** In seconds. */
const patience = 60;

/** In bytes. */
const largest = 8 * 1024 * 1024;

/** Waits a minute at most, and says why it came to nothing. */
const timely =
  (host: string) =>
  <A, R>(effect: Effect.Effect<A, ModuleError | Socket.SocketError, R>): Effect.Effect<A, ModuleError, R> =>
    effect.pipe(
      Effect.timeoutOrElse({
        duration: `${patience} seconds`,
        orElse: () => unreachable(unanswered("late", { seconds: `${patience}` })),
      }),
      Effect.catchTag("SocketError", ({ reason }) =>
        unreachable(reason._tag === "SocketCloseError" ? unanswered("brokeOff") : failureAt(host, reason.cause)),
      ),
    );

/** Whom a connection trusts: the authority of its server and nobody else, or whom everybody trusts. */
const trusting = (authority: string | null) =>
  authority === null
    ? Effect.succeed({})
    : Effect.try({
        // A context takes any text without a word, and trusts nobody then.
        try: () => new X509Certificate(authority),
        catch: () => "The certificate of the authority is not in PEM.",
      }).pipe(Effect.as({ ca: authority }), Effect.catch(refused));

/** What has come in, and is waited for no longer once there is enough. What comes with it is kept for the next time. */
const receiving = Effect.fnUntraced(function* (socket: Socket.Socket) {
  const pull = yield* Socket.readerBytes(socket);
  const waiting = yield* Ref.make<ReadonlyArray<Uint8Array>>([]);
  return Effect.fnUntraced(function* (length: number) {
    if (length > largest) return yield* unreachable(unanswered("tooLong"));
    while (Array.reduce(yield* Ref.get(waiting), 0, (sum, piece) => sum + piece.length) < length) {
      const pieces = yield* pull;
      yield* Ref.update(waiting, (before) => [...before, ...pieces]);
    }
    const all = Buffer.concat(yield* Ref.get(waiting));
    yield* Ref.set(waiting, [all.subarray(length)]);
    return new Uint8Array(all.subarray(0, length));
  });
});

/** The servers come from the settings of plugins, so each is reached only where `Reach` admits, like those of `Http`. */
export const layer = Layer.effect(
  Wires,
  Effect.gen(function* () {
    const { admits } = yield* Reach;

    const connected = Effect.fnUntraced(function* (host: string, { authority, hostname, identity, port }: Listener) {
      const why = hindranceOfHost(admits, hostname, true);
      if (why !== null) return yield* unreachable(unanswered("notAsked", { host, code: barring[why] }));
      const trusted = yield* trusting(authority);
      const secureContext = identity === null ? createSecureContext(trusted) : yield* shownBy(identity, trusted);
      const socket = yield* NodeSocket.makeTls({
        host: hostname,
        port,
        // A server is told under which name it is asked, which no address is.
        ...(Result.isFailure(NetAddress.ipFromString(hostname)) && { servername: hostname }),
        lookup: lookingUp(admits, true),
        secureContext,
        rejectUnauthorized: true,
      });
      // Nobody can write before somebody reads.
      const receive = yield* receiving(socket);
      const { write } = yield* socket.writer;
      return { receive, write };
    });

    return Wires.of({
      open: Effect.fn("Wires.open")(function* (listener) {
        const host = `${listener.hostname}:${listener.port}`;
        yield* leaving;
        const { receive, write } = yield* connected(host, listener).pipe(
          timely(host),
          measured(calls, (exit) => ({ host, answered: Exit.isSuccess(exit) ? "yes" : "no" })),
          Outages.watched(host),
        );
        return {
          send: (bytes) => Effect.andThen(leaving, timely(host)(write(bytes))),
          receive: (length) => timely(host)(receive(length)),
        } satisfies Wire;
      }),
    });
  }),
);
