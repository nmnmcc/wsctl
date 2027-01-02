/** Connections over which messages go both ways, with a server on this machine whose certificate staff trust. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- A certificate is read as Node.js reads it.
import { X509Certificate } from "node:crypto";

import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Layer } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { IpNetwork } from "effect/net";
import type { Socket } from "effect/socket/Socket";

import { Fingerprint } from "#domain/Servers";
import { Sockets } from "#server/modules/Sockets";
import * as Undici from "#server/modules/Undici";
import { Reach } from "#server/security/Reach";

import { inFrontOf, selfSigned } from "../../support/tls.ts";

const signed = selfSigned("localhost");
const server = { verified: false, fingerprint: Fingerprint.make(new X509Certificate(signed.cert).fingerprint256) };

/** Says who has come, and then whatever it hears. */
const screen = HttpRouter.add(
  "GET",
  "/screen",
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const socket = yield* request.upgrade;
    const { pull } = yield* socket.reader;
    const { write, writeAll } = yield* socket.writer;
    yield* write(`${request.headers["authorization"]} speaks ${request.headers["sec-websocket-protocol"]}`);
    yield* Effect.ignore(Effect.forever(Effect.flatMap(pull, writeAll)));
    return HttpServerResponse.empty();
  }).pipe(Effect.scoped),
);

/** The port at which it speaks TLS. */
class Port extends Context.Service<Port, number>()("test/server/modules/Sockets/Port") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { address } = yield* HttpServer.HttpServer;
      return "port" in address ? yield* inFrontOf(address.port, signed) : 0;
    }),
  ).pipe(Layer.provideMerge(HttpRouter.serve(screen)), Layer.provide(NodeHttpServer.layerTest));
}

const within = (network: string) =>
  Undici.layer.pipe(
    Layer.provide(Layer.succeed(Reach, Reach.within([IpNetwork.fromStringUnsafe(network)]))),
    Layer.provideMerge(Port.layer),
  );

const beginning = { headers: { authorization: "token" }, protocols: ["binary"] };

const next = (socket: Socket) => Effect.map(socket.reader, ({ pull }) => pull);

layer(within("127.0.0.0/8"), { excludeTestServices: true })("A connection to a server", (test) => {
  test.effect("shows what lets wsctl in, and brings text as text and bytes as bytes", () =>
    Effect.gen(function* () {
      const { open } = yield* Sockets;
      const socket = yield* open(server, new URL(`wss://127.0.0.1:${yield* Port}/screen`), beginning);
      const pull = yield* next(socket);
      const { write } = yield* socket.writer;
      assert.deepStrictEqual([...(yield* pull)], ["token speaks binary"]);
      yield* write("a key");
      assert.deepStrictEqual([...(yield* pull)], ["a key"]);
      yield* write(new Uint8Array([7, 8]));
      assert.deepStrictEqual([...(yield* pull)], [new Uint8Array([7, 8])]);
    }).pipe(Effect.scoped),
  );

  test.effect("is not opened to one with another certificate than the one that is trusted", () =>
    Effect.gen(function* () {
      const { open } = yield* Sockets;
      const url = new URL(`wss://127.0.0.1:${yield* Port}/screen`);
      const other = { verified: false, fingerprint: Fingerprint.make(Array.join(Array.replicate("AB", 32), ":")) };
      assert.strictEqual((yield* Effect.flip(open(other, url, beginning))).reason, "Unreachable");
      assert.strictEqual(
        (yield* Effect.flip(open({ ...server, verified: true }, url, beginning))).reason,
        "Unreachable",
      );
    }).pipe(Effect.scoped),
  );
});

layer(within("10.0.0.0/8"), { excludeTestServices: true })("A connection to a network that is not admitted", (test) => {
  test.effect("is not opened", () =>
    Effect.gen(function* () {
      const { open } = yield* Sockets;
      const url = new URL(`wss://127.0.0.1:${yield* Port}/screen`);
      assert.strictEqual((yield* Effect.flip(open(server, url, beginning))).reason, "Unreachable");
    }).pipe(Effect.scoped),
  );
});
