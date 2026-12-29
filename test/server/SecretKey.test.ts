/** What still works once the key is gone with which wsctl has sealed what it has to read again. */
import { assert, layer } from "@effect/vitest";
import { getTableName } from "drizzle-orm";
import { Array, Effect, Layer, Option, Redacted } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { SqlClient } from "effect/sql";

import { staffCookie } from "#domain/api/Access";
import { Changes } from "#server/database/Changes";
import * as Health from "#server/Health";
import * as Answers from "#server/http/Answers";
import { Assets } from "#server/http/Assets";
import { Backend } from "#server/http/Backend";
import * as Modules from "#server/Modules";
import { inquiry, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import * as SealedSecrets from "#server/SealedSecrets";
import * as Sessions from "#server/Sessions";

import { addAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const services = Layer.mergeAll(Backend.layer, Changes.layer, Assets.none).pipe(
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provideMerge(World.layer),
);

/** Has everything that is sealed be so with a key that nobody has. It is known by the first bytes, and none has these. */
const loseKey = Effect.gen(function* () {
  const client = yield* SqlClient.SqlClient;
  const unknown = client.literal("'\\x00000000'::bytea from 1 for 4");
  yield* Effect.forEach(
    SealedSecrets.places,
    ({ sealed, table }) =>
      client`update ${client(getTableName(table))} set ${client(sealed.name)} =
        overlay(${client(sealed.name)} placing ${unknown}) where ${client(sealed.name)} is not null`,
    { discard: true },
  );
  yield* client`update settings set value = jsonb_set(value, '{sealed}', to_jsonb(encode(
    overlay(decode(value ->> 'sealed', 'base64') placing ${unknown}), 'base64')))
    where jsonb_typeof(value -> 'sealed') = 'string'`;
});

const statusOf = Effect.fnUntraced(function* (path: string, headers: Readonly<Record<string, string>> = {}) {
  const answer = yield* HttpRouter.toHttpEffect(Answers.layer);
  const request = new Request(`https://my.example.com${path}`, { headers: { "accept-language": "en", ...headers } });
  const response = HttpServerResponse.toWeb(
    yield* Effect.provideService(answer, HttpServerRequest.HttpServerRequest, HttpServerRequest.fromWeb(request)),
  );
  return response.status;
}, Effect.scoped);

layer(services, { buildPerTest: true })("Without the key of its secrets", (test) => {
  test.effect("wsctl shows all of its pages", () =>
    Effect.gen(function* () {
      yield* World.setRules({ companyName: "One Hosting" });
      const token = yield* operation(Sessions.begin({ _tag: "Admin", id: yield* addAdmin("Root") }, ["password"]));
      const staff = { cookie: `${staffCookie.key}=${Redacted.value(token)}` };
      yield* loseKey;
      const pages = ["/", "/store", "/login", "/register", "/admin/login"];
      const forStaff = ["/admin", "/admin/setup", "/admin/connections", "/admin/health"];
      const found = [
        ...(yield* Effect.forEach(pages, (path) => Effect.map(statusOf(path), (status) => [path, status] as const))),
        ...(yield* Effect.forEach(forStaff, (path) =>
          Effect.map(statusOf(path, staff), (status) => [path, status] as const),
        )),
      ];
      assert.deepStrictEqual(
        found,
        Array.map([...pages, ...forStaff], (path) => [path, 200] as const),
      );
    }),
  );

  test.effect("wsctl says how much is lost, and nothing as long as the key is there", () =>
    Effect.gen(function* () {
      const lost = Effect.map(inquiry(Health.state), ({ findings, fine }) => ({
        isFine: Array.contains(fine, "SecretsLost"),
        secrets: Array.flatMap(findings, (finding) => (finding._tag === "SecretsLost" ? finding.secrets : [])),
      }));
      assert.deepStrictEqual(yield* lost, { isFine: true, secrets: [] });
      yield* loseKey;
      // A server, a payment provider and two registrars.
      assert.deepStrictEqual(yield* lost, { isFine: false, secrets: [{ of: "connections", count: 4 }] });
    }),
  );

  test.effect("staff enter an account again, which then works as before", () =>
    Effect.gen(function* () {
      const gateway = Effect.map(inquiry(Modules.gatewayList), (all) =>
        Array.findFirst(all, ({ name }) => name === "stripe").pipe(Option.map(({ enabled }) => enabled)),
      );
      yield* loseKey;
      assert.deepStrictEqual(yield* gateway, Option.some(false));
      yield* Payments.saveGateway({
        name: "stripe",
        enabled: true,
        settings: {
          secretKey: Redacted.make("sk"),
          webhookSecret: Redacted.make("whsec"),
          keepMethods: true,
          publishableKey: "",
        },
      });
      assert.deepStrictEqual(yield* gateway, Option.some(true));
    }),
  );

  test.effect("none of its sealed columns is forgotten", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const found = yield* client`select table_name || '.' || column_name as name from information_schema.columns
        where table_schema = 'public' and data_type = 'bytea' order by 1`;
      const listed = Array.map(SealedSecrets.places, ({ sealed, table }) => `${getTableName(table)}.${sealed.name}`);
      const names = Array.map(found, ({ name }) => String(name));
      assert.deepStrictEqual(
        Array.filter(names, (name) => !Array.contains(listed, name) && !/digest|fingerprint/.test(name)),
        // Digests as well, a name that a device knows, and the public halves of keys.
        [
          "authorizations.code",
          "authorizations.renewal",
          "kept_calls.caller",
          "let_ins.sign_in",
          "passkeys.credential",
          "passkeys.public_key",
          "push_browsers.public_key",
          "push_keys.public_key",
          "tries.subject",
          "wrong_tries.subject",
        ],
      );
    }),
  );
});
