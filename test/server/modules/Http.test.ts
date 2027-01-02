// oxlint-disable-next-line effecttsgo/node-builtin-import -- A certificate is read as Node.js reads it.
import { X509Certificate } from "node:crypto";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- NodeHttpServer wants the server of Node.js.
import { createServer as createPlainServer } from "node:http";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- A panel speaks TLS, which Effect does not serve.
import { createServer } from "node:https";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- What Node.js trusts is asked and changed here.
import { getCACertificates, setDefaultCACertificates, TLSSocket } from "node:tls";

import { NodeHttpClient, NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Layer, Option, Record, Redacted, Ref, Result, Schema, String, Struct } from "effect";
import { Headers, HttpClient, HttpClientRequest, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { IpNetwork } from "effect/net";

import { Fingerprint } from "#domain/Servers";
import { HostName } from "#domain/Text";
import { exchange, glance, Http, json, opened, Visited } from "#server/modules/Http";
import * as Undici from "#server/modules/Undici";
import { Reach } from "#server/security/Reach";

import { simulate } from "../../support/http.ts";
import { selfSigned } from "../../support/tls.ts";
import { watching } from "../../support/watching.ts";

const signed = selfSigned("localhost");
const fingerprint = Fingerprint.make(new X509Certificate(signed.cert).fingerprint256);

/** A server on this machine that answers "yes" with a certificate that it signed itself. */
const fresh = Effect.acquireRelease(
  Effect.callback<ReturnType<typeof createServer>>((resume) => {
    const server = createServer(signed, (_, response) => response.end("yes"));
    server.listen(0, "127.0.0.1", () => resume(Effect.succeed(server)));
  }),
  (server) =>
    Effect.callback<void>((resume) => {
      server.close(() => resume(Effect.void));
    }),
);

const portOf = (server: ReturnType<typeof createServer>) =>
  Effect.map(Schema.decodeUnknownEffect(Schema.Struct({ port: Schema.Int }))(server.address()), Struct.get("port"));

// Another part of the program has a client of its own, which neither of these may be.
const clients = Undici.layer.pipe(
  Layer.provide(Layer.succeed(Reach, Reach.within([IpNetwork.fromStringUnsafe("127.0.0.0/8")]))),
  Layer.provideMerge(NodeHttpClient.layerUndici),
);

layer(clients, { excludeTestServices: true })("Requests to other systems", (test) => {
  test.effect("say why there was no connection, and not which address was asked", () =>
    Effect.gen(function* () {
      const { verifying } = yield* Http;
      // Nothing listens on this port.
      const request = HttpClientRequest.get("http://127.0.0.1:1/api?key=secret");
      const { detail, reason } = yield* Effect.flip(exchange(verifying, request));
      assert.deepStrictEqual(
        { detail, reason },
        { reason: "Unreachable", detail: "127.0.0.1:1 refuses the connection (ECONNREFUSED)." },
      );
    }),
  );

  test.effect("say that there is no encryption where something else answers", () =>
    Effect.gen(function* () {
      const { verifying } = yield* Http;
      const { address } = yield* NodeHttpServer.make(() => createPlainServer(), { host: "127.0.0.1", port: 0 });
      const port = "port" in address ? address.port : 0;
      const { detail } = yield* Effect.flip(exchange(verifying, HttpClientRequest.get(`https://localhost:${port}/`)));
      assert.strictEqual(detail, `localhost:${port} does not encrypt at this port (ERR_SSL_WRONG_VERSION_NUMBER).`);
    }).pipe(Effect.scoped),
  );

  test.effect("take a certificate that is not valid only where it is the one that is trusted", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { pinned, verifying } = yield* Http;
        const port = yield* portOf(yield* fresh);
        const request = HttpClientRequest.get(`https://localhost:${port}/`);
        const { text } = yield* exchange(pinned(fingerprint), request);
        const { detail } = yield* Effect.flip(exchange(verifying, request));
        const other = Fingerprint.make(Array.join(Array.replicate("AB", 32), ":"));
        const unknown = yield* Effect.flip(exchange(pinned(other), request));
        const untrusted = yield* Effect.flip(exchange(pinned(null), request));
        assert.deepStrictEqual(
          { text, detail },
          {
            text: "yes",
            detail: `localhost:${port} shows a certificate that it has signed itself (DEPTH_ZERO_SELF_SIGNED_CERT).`,
          },
        );
        for (const { certificate, detail: told, reason } of [unknown, untrusted]) {
          assert.deepStrictEqual(
            { certificate, told, reason },
            {
              certificate: fingerprint,
              told: `The server shows a certificate that is not trusted, with the SHA-256 fingerprint ${fingerprint}.`,
              reason: "Unreachable",
            },
          );
        }
      }),
    ),
  );

  test.effect("know a server that they trust on every connection, however soon they come again", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { pinned } = yield* Http;
        // Whoever comes again may resume the session that was agreed on, and is not shown the certificate then. The name
        // localhost would hide it: nobody answers at its first address, and the session is lost with that attempt.
        const request = HttpClientRequest.get(`https://127.0.0.1:${yield* portOf(yield* fresh)}/`, {
          headers: { connection: "close" },
        });
        const answers = yield* Effect.replicateEffect(exchange(pinned(fingerprint), request), 5);
        assert.deepStrictEqual(Array.map(answers, Struct.get("text")), Array.replicate("yes", 5));
      }),
    ),
  );
});

/** An authority on this machine, which everybody trusts for now, and which answers with the name of whoever comes. */
const authority = Effect.gen(function* () {
  const own = selfSigned("localhost");
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const before = getCACertificates("default");
      setDefaultCACertificates([...before, own.cert]);
      return before;
    }),
    (before) => Effect.sync(() => setDefaultCACertificates(before)),
  );
  const server = yield* Effect.acquireRelease(
    Effect.callback<ReturnType<typeof createServer>>((resume) => {
      const made = createServer({ ...own, requestCert: true, rejectUnauthorized: false }, ({ socket }, response) => {
        const shown = socket instanceof TLSSocket ? socket.getPeerCertificate().fingerprint256 : undefined;
        response.end(shown ?? "nobody");
      });
      made.listen(0, "127.0.0.1", () => resume(Effect.succeed(made)));
    }),
    (made) =>
      Effect.callback<void>((resume) => {
        made.close(() => resume(Effect.void));
        made.closeAllConnections();
      }),
  );
  return HttpClientRequest.get(`https://localhost:${yield* portOf(server)}/`);
});

layer(clients, { excludeTestServices: true })("Requests of a company to an authority", (test) => {
  test.effect("show the certificate of the company, and nobody else's", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { identified, verifying } = yield* Http;
        const request = yield* authority;
        const company = selfSigned("Example Hosting");
        const client = yield* identified({ certificate: company.cert, key: Redacted.make(company.key) });
        const { text } = yield* exchange(client, request);
        assert.strictEqual(text, new X509Certificate(company.cert).fingerprint256);
        assert.strictEqual((yield* exchange(verifying, request)).text, "nobody");
      }),
    ),
  );

  test.effect("are not made with a key that belongs to another certificate", () =>
    Effect.gen(function* () {
      const { identified } = yield* Http;
      const { cert } = selfSigned("Example Hosting");
      const { key } = selfSigned("Example Hosting");
      const { detail, reason } = yield* Effect.flip(identified({ certificate: cert, key: Redacted.make(key) }));
      assert.deepStrictEqual(
        { detail, reason },
        {
          reason: "Refused",
          detail: "The certificate and the private key do not belong together, or are not in PEM.",
        },
      );
    }),
  );
});

/** Every way to ask another system for something, whatever comes of it. */
const ways = {
  exchange: (client: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) =>
    Effect.ignore(exchange(client, request)),
  glance: (client: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) =>
    Effect.ignore(glance(HttpClient.withScope(client), request)),
  opened: (client: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) =>
    Effect.ignore(opened(client, request)),
};

layer(clients, { excludeTestServices: true })("The traces of requests to other systems", (test) => {
  test.effect.each(Record.keys(ways))("name the system, and nothing else of the address: %s", (way) =>
    Effect.scoped(
      Effect.gen(function* () {
        const { pinned, verifying } = yield* Http;
        const { all, watched } = watching();
        const port = yield* portOf(yield* fresh);
        const request = HttpClientRequest.get(`https://localhost:${port}/hush/file?key=hush`);
        const watchers = yield* Layer.build(watched);
        // One that answers, and one that is not trusted.
        yield* Effect.provideContext(ways[way](pinned(fingerprint), request), watchers);
        yield* Effect.provideContext(ways[way](verifying, request), watchers);
        assert.isTrue(Array.some(all, String.includes(`localhost:${port}`)));
        assert.deepStrictEqual(Array.filter(all, String.includes("hush")), []);
      }),
    ),
  );
});

/** A server on this machine, and which of its pages were asked for. */
const listening = Effect.gen(function* () {
  const asked = yield* Ref.make<ReadonlyArray<string>>([]);
  yield* HttpServer.serveEffect(
    Effect.gen(function* () {
      const { url } = yield* HttpServerRequest.HttpServerRequest;
      yield* Ref.update(asked, (before) => [...before, url]);
      return url === "/away" ? HttpServerResponse.redirect("/secret") : HttpServerResponse.empty({ status: 204 });
    }),
  );
  const { address } = yield* HttpServer.HttpServer;
  assert("port" in address);
  return { port: address.port, asked: Ref.get(asked) };
});

const reaching = (networks: ReadonlyArray<string>) =>
  Layer.merge(
    Undici.layer.pipe(
      Layer.provide(
        Layer.succeed(Reach, Reach.within(Array.map(networks, (network) => IpNetwork.fromStringUnsafe(network)))),
      ),
    ),
    NodeHttpServer.layerTest,
  );

const barred =
  "could not be asked (the address is not one on the internet, and WSCTL_REACHABLE_NETWORKS does not name it).";

layer(reaching([]), { excludeTestServices: true })("Addresses that someone typed in", (test) => {
  test.effect("do not lead into the own network, whatever they are written like", () =>
    Effect.gen(function* () {
      const { outward } = yield* Http;
      const { asked, port } = yield* listening;
      const hosts = ["127.0.0.1", "localhost", "[::1]", "2130706433", "0x7f.1", "[::ffff:127.0.0.1]", "0.0.0.0"];
      for (const host of hosts) {
        const request = HttpClientRequest.get(`http://${host}:${port}/secret`);
        const { detail } = yield* Effect.flip(exchange(outward, request));
        assert.include(detail, barred, host);
      }
      const open = yield* Effect.flip(exchange(outward, HttpClientRequest.get("http://8.8.8.8/")));
      assert.include(open.detail, "the address has no https://");
      assert.deepStrictEqual(yield* asked, []);
    }),
  );
});

// A plugin runs with the rights of wsctl: what it may reach is decided by wsctl, whatever client it takes.
const closed = Undici.layer.pipe(
  Layer.provide(Layer.succeed(Reach, Reach.within([]))),
  Layer.provideMerge(NodeHttpClient.layerUndici),
);

layer(closed, { excludeTestServices: true })("The requests of drivers", (test) => {
  test.effect("do not lead into the own network, not even to a server whose certificate is trusted", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { outward, pinned, verifying } = yield* Http;
        const request = HttpClientRequest.get(`https://localhost:${yield* portOf(yield* fresh)}/`);
        for (const client of [verifying, pinned(fingerprint), outward]) {
          const { detail } = yield* Effect.flip(exchange(client, request));
          assert.include(detail, barred);
        }
      }),
    ),
  );

  test.effect("reach a server there while a panel is asked about it, and nothing else beside it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { outward, pinned } = yield* Http;
        const port = yield* portOf(yield* fresh);
        const at = (host: string) => HttpClientRequest.get(`https://${host}:${port}/`);
        const visiting = Effect.provideService(Visited, HostName.make("127.0.0.1"));
        const { text } = yield* visiting(exchange(pinned(fingerprint), at("127.0.0.1")));
        assert.strictEqual(text, "yes");
        for (const [client, host] of [
          [pinned(fingerprint), "localhost"],
          [outward, "127.0.0.1"],
        ] as const) {
          const { detail } = yield* visiting(Effect.flip(exchange(client, at(host))));
          assert.include(detail, barred, host);
        }
        assert.include((yield* Effect.flip(exchange(pinned(fingerprint), at("127.0.0.1")))).detail, barred);
      }),
    ),
  );
});

layer(reaching(["127.0.0.0/8"]), { excludeTestServices: true })(
  "Networks that whoever runs wsctl has opened",
  (test) => {
    test.effect("are reached, and nothing that they lead on to", () =>
      Effect.gen(function* () {
        const { outward } = yield* Http;
        const { asked, port } = yield* listening;
        const at = (path: string) => HttpClientRequest.post(`http://127.0.0.1:${port}${path}`);
        assert.deepInclude(yield* exchange(outward, at("/here")), { status: 204, text: "" });
        assert.deepInclude(yield* exchange(outward, at("/away")), { status: 302 });
        assert.deepStrictEqual(yield* asked, ["/here", "/away"]);
      }),
    );
  },
);

/** What is said of an answer that should have been something else. */
const said = (type: string, text: string, status = 200) =>
  Effect.map(
    Effect.flip(
      json(Schema.Struct({ data: Schema.Int }))({ status, headers: Headers.fromInput({ "content-type": type }), text }),
    ),
    Struct.get("detail"),
  );

/** What comes of an answer of so many bytes that is read as a whole. */
const read = (length: number) =>
  Effect.gen(function* () {
    const { http } = yield* simulate(() => ({ body: String.repeat(length)("a") }));
    const { verifying } = Context.get(yield* Layer.build(http), Http);
    return yield* Effect.result(exchange(verifying, HttpClientRequest.get("https://panel.example/list")));
  });

layer(Layer.empty)("An answer that is read as a whole", (test) => {
  test.effect("is no longer than 8 MiB, so that none fills the memory", () =>
    Effect.gen(function* () {
      const most = 8 * 1024 * 1024;
      assert.deepStrictEqual(
        Result.map(yield* read(most), ({ text }) => text.length),
        Result.succeed(most),
      );
      const failure = Result.getFailure(yield* read(most + 1));
      assert.deepStrictEqual(Option.map(failure, Struct.get("detail")), Option.some("The answer is too long."));
    }),
  );
});

layer(Layer.empty)("An answer that is not one", (test) => {
  test.effect("is told with what came instead of it, and with what to look at", () =>
    Effect.gen(function* () {
      assert.strictEqual(
        yield* said("text/html; charset=utf-8", "<!doctype html>"),
        "Expected JSON from an API and got text/html with status 200. Check the host name and the port, and what answers there.",
      );
      assert.strictEqual(
        yield* said("<script>", ""),
        "Expected JSON from an API and got an answer without a type with status 200. Check the host name and the port, and what answers there.",
      );
    }),
  );

  test.effect("is no other system if it is JSON, whatever type it has", () =>
    Effect.gen(function* () {
      const undocumented =
        "The API did not answer as it is documented to. Check whether the version of the system is one that wsctl supports.";
      assert.strictEqual(yield* said("application/json", "{}"), undocumented);
      assert.strictEqual(yield* said("application/problem+json", ""), undocumented);
      assert.strictEqual(yield* said("text/html", "{}"), undocumented);
      assert.strictEqual(yield* said("application/json", "{}", 500), "The API answered with status 500.");
    }),
  );
});
