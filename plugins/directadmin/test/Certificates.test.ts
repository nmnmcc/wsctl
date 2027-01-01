import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Predicate, Redacted, Schema, String } from "effect";

import { directadmin } from "../src/DirectAdmin.ts";

const { account, play, server } = Panels;

const pem = (content: string) => `-----BEGIN CERTIFICATE-----\n${content}\n-----END CERTIFICATE-----`;
const key = "-----BEGIN PRIVATE KEY-----\nbWFkZSB1cA==\n-----END PRIVATE KEY-----\n";
const bought = {
  certificate: `${pem("b25l")}\n`,
  above: `${pem("dHdv")}\n${pem("dGhyZWU=")}\n`,
  key: Redacted.make(key),
  request: "-----BEGIN CERTIFICATE REQUEST-----\nYXNr\n-----END CERTIFICATE REQUEST-----\n",
};

const website = "/api/domain-tls/domains/example.com/";
/** What is asked for of the website. */
const commandOf = ({ method, url }: Received) => `${method} ${String.replace(website, "")(url.pathname)}${url.search}`;

const Json = Schema.fromJsonString(Schema.Unknown);
const read = Schema.decodeEffect(Json);
const write = Schema.encodeEffect(Json);

const open = Effect.fnUntraced(function* (reply: Reply | ((command: string) => Reply), reseller = false) {
  const { driver, received } = yield* play(directadmin, (request) =>
    Predicate.isFunction(reply) ? reply(commandOf(request)) : reply,
  );
  const { certificates } = yield* driver.open(server, { package: "basic", ip: "", reseller });
  assert(certificates !== undefined);
  const { release } = certificates;
  assert(release !== undefined);
  return {
    install: (certificate = bought) => certificates.install(account, certificate),
    received,
    release: release(account),
  };
});

layer(database())("A certificate that was bought, at DirectAdmin", (it) => {
  it.effect("takes the place of the one of the domain, which DirectAdmin then leaves alone", () =>
    Effect.gen(function* () {
      // The answer has the key in it again.
      const { install, received } = yield* open({ body: yield* write({ key }) });
      yield* install();
      const [request, ...others] = yield* received;
      assert(request !== undefined);
      assert.lengthOf(others, 0);
      const { body, headers, method, url } = request;
      assert.deepStrictEqual(
        [method, url.pathname, url.search],
        ["PUT", "/api/domain-tls/domains/example.com/certs/example.com/files", "?update-acme-skiplist=true"],
      );
      assert.strictEqual(headers["authorization"], `Basic ${btoa("reseller|joshop:TOKEN123")}`);
      assert.deepStrictEqual(yield* read(body), {
        cert: bought.certificate,
        chain: [pem("dHdv"), pem("dGhyZWU=")],
        key,
      });
    }),
  );

  it.effect("can come without others above it, and for the website of a reseller", () =>
    Effect.gen(function* () {
      const { install, received } = yield* open({ body: "{}" }, true);
      yield* install({ ...bought, above: "" });
      const [request] = yield* received;
      assert.deepStrictEqual(yield* read(request?.body ?? ""), { cert: bought.certificate, chain: [], key });
    }),
  );

  it.effect("is not installed if DirectAdmin says so, whose words do not repeat the key", () =>
    Effect.gen(function* () {
      const problemOf = Effect.fnUntraced(function* (status: number, problem: unknown) {
        const { install } = yield* open({ status, body: yield* write(problem) });
        return yield* failureOf(install());
      });
      assert.deepStrictEqual(
        yield* problemOf(409, { type: "TLS_CERTIFICATE_INVALID", message: `No certificate is for this key: ${key}` }),
        { reason: "Refused", detail: "No certificate is for this key: ••••••••\n" },
      );
      assert.deepStrictEqual(yield* problemOf(404, { type: "NOT_FOUND" }), {
        reason: "Refused",
        detail: "DirectAdmin does not know this website, or this version of it is too old for that.",
      });
      assert.deepStrictEqual(yield* problemOf(500, { type: "INTERNAL_ERROR", message: "The disk is full." }), {
        reason: "Unreachable",
        detail: "The disk is full.",
      });
      assert.strictEqual((yield* problemOf(403, { type: "ACCESS_DENIED" })).reason, "Refused");
    }),
  );

  it.effect("makes room for those that DirectAdmin gets by itself, if it does so for the website", () =>
    Effect.gen(function* () {
      const commandsOf = Effect.fnUntraced(function* (enabled: boolean, begun: Reply) {
        const { received, release } = yield* open((command) => {
          if (command === "GET acme-config") return { body: `{"enabled":${enabled}}` };
          return String.startsWith("POST ")(command) ? begun : { status: 204, body: null };
        });
        yield* release;
        return Array.map(yield* received, commandOf);
      });
      const all = [
        "GET acme-config",
        "DELETE certs/example.com?update-acme-skiplist=true",
        "POST provision-certs?nonblock=true",
      ];
      assert.deepStrictEqual(yield* commandsOf(true, { body: "{}" }), all);
      const early = { status: 490, body: yield* write({ type: "RATELIMIT_REACHED" }) };
      assert.deepStrictEqual(yield* commandsOf(true, early), all);
      assert.deepStrictEqual(yield* commandsOf(false, { body: "{}" }), ["GET acme-config"]);
    }),
  );
});
