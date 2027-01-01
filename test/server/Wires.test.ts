import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import { assert, describe, it } from "@effect/vitest";
import { Array, Context, Effect, Fiber, Layer, Number, Redacted, Ref, Struct } from "effect";
import { IpNetwork } from "effect/net";
import { Socket } from "effect/socket";
import { TestClock } from "effect/testing";

import * as Changes from "#server/database/Changes";
import type { ModuleError } from "#server/modules/ModuleError";
import { type Listener, Wires } from "#server/modules/Wires";
import * as Wiring from "#server/modules/Wiring";
import { Reach } from "#server/security/Reach";

import { selfSigned } from "../support/tls.ts";

/** The wires, as they lead where only the networks are open. */
const within = (...networks: ReadonlyArray<string>) =>
  Layer.build(
    Layer.provide(Wiring.layer, Layer.succeed(Reach, Reach.within(Array.map(networks, IpNetwork.fromStringUnsafe)))),
  ).pipe(Effect.map(Context.get(Wires)));

const ownMachine = "127.0.0.0/8";

const signed = selfSigned("localhost");
const mine = selfSigned("billing.example.com");

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (received: Uint8Array) => new TextDecoder().decode(received);

/** A server on this machine that says the pieces one after the other, and then repeats what it hears. */
const serving = Effect.fnUntraced(function* (
  { ends = false, pieces = ["yes"] }: { readonly pieces?: ReadonlyArray<string>; readonly ends?: boolean } = {},
  options: Parameters<typeof NodeSocketServer.makeTls>[0] = signed,
) {
  const met = yield* Ref.make(0);
  const server = yield* NodeSocketServer.makeTls({ ...options, port: 0, host: "127.0.0.1" });
  yield* Effect.forkScoped(
    server.run((socket) =>
      Effect.gen(function* () {
        yield* Ref.update(met, Number.increment);
        const pull = yield* Socket.readerBytes(socket);
        const { write } = yield* socket.writer;
        yield* Effect.forEach(pieces, (piece) => Effect.andThen(write(bytes(piece)), pause));
        if (ends) return undefined;
        return yield* Effect.forever(Effect.flatMap(pull, (heard) => Effect.forEach(heard, write)));
      }).pipe(Effect.scoped, Effect.ignore),
    ),
  );
  if (!("port" in server.address)) return yield* Effect.die("It listens on no port.");
  const { port } = server.address;
  const listener: Listener = { hostname: "localhost", port, identity: null, authority: signed.cert };
  return { listener, met: Ref.get(met) };
});

/** Lets what was written leave on its own, and does not wait for the clock of the test. */
const pause = Effect.callback<void>((resume) => {
  setImmediate(() => resume(Effect.void));
});

const failing = <A, R>(attempt: Effect.Effect<A, ModuleError, R>) =>
  Effect.map(Effect.flip(attempt), Struct.pick(["reason", "detail"]));

describe("A wire", () => {
  it.effect("gives as many bytes as it is asked for, in whatever pieces they come", () =>
    Effect.gen(function* () {
      const wires = yield* within(ownMachine);
      const { listener } = yield* serving({ pieces: ["o", "ne t", "wo three"] });
      const [wire, isOfDatabase] = yield* Changes.alone(wires.open(listener));
      assert.isFalse(isOfDatabase);
      assert.strictEqual(text(yield* wire.receive(3)), "one");
      assert.strictEqual(text(yield* wire.receive(0)), "");
      assert.strictEqual(text(yield* wire.receive(10)), " two three");
      yield* wire.send(bytes("<é>"));
      assert.strictEqual(text(yield* wire.receive(4)), "<é>");
    }),
  );

  it.effect("ends where the scope does", () =>
    Effect.gen(function* () {
      const wires = yield* within(ownMachine);
      const { listener } = yield* serving();
      const wire = yield* Effect.scoped(wires.open(listener));
      assert.strictEqual((yield* failing(wire.receive(4))).reason, "Unreachable");
    }),
  );

  it.effect("breaks off with the server, which cannot make it wait or keep more than it takes", () =>
    Effect.gen(function* () {
      const wires = yield* within(ownMachine);
      const ending = yield* wires.open((yield* serving({ ends: true })).listener);
      assert.deepStrictEqual(yield* failing(ending.receive(4)), {
        reason: "Unreachable",
        detail: "The answer broke off.",
      });

      const wire = yield* wires.open((yield* serving()).listener);
      assert.deepStrictEqual(yield* failing(wire.receive(0xff_ff_ff_ff)), {
        reason: "Unreachable",
        detail: "The answer is too long.",
      });
      const waiting = yield* Effect.forkChild(failing(wire.receive(4)), { startImmediately: true });
      yield* TestClock.adjust("60 seconds");
      assert.deepStrictEqual(yield* Fiber.join(waiting), {
        reason: "Unreachable",
        detail: "There was no answer within 60 seconds.",
      });
    }),
  );

  it.effect("leads only to a server whose certificate is valid for its name", () =>
    Effect.gen(function* () {
      const wires = yield* within(ownMachine);
      const { listener } = yield* serving();
      const host = `localhost:${listener.port}`;
      const unknown = {
        reason: "Unreachable",
        detail: `${host} shows a certificate that it has signed itself (DEPTH_ZERO_SELF_SIGNED_CERT).`,
      };
      assert.deepStrictEqual(yield* failing(wires.open({ ...listener, authority: null })), unknown);
      assert.deepStrictEqual(yield* failing(wires.open({ ...listener, authority: mine.cert })), unknown);

      const other = yield* serving({}, mine);
      assert.deepStrictEqual(yield* failing(wires.open({ ...other.listener, authority: mine.cert })), {
        reason: "Unreachable",
        detail: `localhost:${other.listener.port} shows a certificate for another name (ERR_TLS_CERT_ALTNAME_INVALID).`,
      });
      assert.strictEqual(yield* other.met, 0);
    }),
  );

  it.effect("shows who it is to a server that wants to know", () =>
    Effect.gen(function* () {
      const wires = yield* within(ownMachine);
      const { listener } = yield* serving({}, { ...signed, ca: mine.cert, requestCert: true });
      const identity = { certificate: mine.cert, key: Redacted.make(mine.key) };
      const wire = yield* wires.open({ ...listener, identity });
      assert.strictEqual(text(yield* wire.receive(3)), "yes");

      const stranger = yield* Effect.flatMap(wires.open(listener), ({ receive }) => receive(3)).pipe(failing);
      assert.strictEqual(stranger.reason, "Unreachable");

      const mixed = { ...identity, certificate: signed.cert };
      assert.deepStrictEqual(yield* failing(wires.open({ ...listener, identity: mixed })), {
        reason: "Refused",
        detail: "The certificate and the private key do not belong together, or are not in PEM.",
      });
      assert.deepStrictEqual(yield* failing(wires.open({ ...listener, authority: "the registry" })), {
        reason: "Refused",
        detail: "The certificate of the authority is not in PEM.",
      });
    }),
  );

  it.effect("leads nowhere that whoever runs wsctl has not opened, written out or behind a name", () =>
    Effect.gen(function* () {
      const wires = yield* within();
      const { listener, met } = yield* serving();
      // What ends with a dot is a name like any other, and is looked up.
      for (const hostname of ["127.0.0.1", "localhost", "localhost.", "169.254.169.254", "::1"]) {
        assert.deepStrictEqual(yield* failing(wires.open({ ...listener, hostname })), {
          reason: "Unreachable",
          detail: `${hostname}:${listener.port} could not be asked (the address is not one on the internet, and WSCTL_REACHABLE_NETWORKS does not name it).`,
        });
      }
      assert.strictEqual(yield* met, 0);
    }),
  );

  it.effect("says that nothing listens there", () =>
    Effect.gen(function* () {
      const wires = yield* within(ownMachine);
      const nobody = { hostname: "127.0.0.1", port: 1, identity: null, authority: null };
      assert.deepStrictEqual(yield* failing(wires.open(nobody)), {
        reason: "Unreachable",
        detail: "127.0.0.1:1 refuses the connection (ECONNREFUSED).",
      });
    }),
  );
});
