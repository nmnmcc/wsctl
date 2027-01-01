/** Duo, which a function plays: it looks at what is signed, and signs what it says of whoever was sent there. */
import { assert, layer } from "@effect/vitest";
import { database, json, open, problemsOf, type Received } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Layer, Redacted, Result, Schema, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import { duo } from "../src/Duo.ts";
import plugin from "../src/index.ts";

const secret = "PoXm9Lk2vJq7Rz4tYw8bNc3dFg6hTs1aUe5iKo0p";
const settings = { audience: "staff", clientId: "DIXYZV6YM8IFYVWBINCA", secret, host: "api-1b9bb8a4.duosecurity.com" };
const root = `https://${settings.host}`;
const back = new URL("https://my.example/admin/login/step/duo");
const holder = "ada@example.com";
const state = "abcdefghijklmnopqrstuvwxyz012345";

const crypto = Layer.provideMerge(Mac.layerWebCrypto, SecureRandom.layerWebCrypto);

const encoder = new TextEncoder();
const Json = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));
type Claims = typeof Json.Type;
const written = Schema.encodeEffect(Json);

/** Signs with the secret as it stands, unlike the plugin, which has to fill it up. */
const tagOf = Effect.fnUntraced(function* (text: string) {
  const mac = yield* Mac.Mac;
  const key = yield* Mac.key(Mac.hmacSha512, encoder.encode(secret));
  return Base64Url.encode(yield* mac.sign(key, encoder.encode(text)));
});

const signed = Effect.fnUntraced(function* (claims: Claims) {
  const parts = [yield* written({ alg: "HS512", typ: "JWT" }), yield* written(claims)];
  const text = Array.join(
    Array.map(parts, (part) => Base64Url.encode(encoder.encode(part))),
    ".",
  );
  return `${text}.${yield* tagOf(text)}`;
});

const partOf = (part: string) =>
  Schema.decodeEffect(Json)(new TextDecoder().decode(Result.getOrThrow(Base64Url.decode(part))));

/** What a token says, once its signature was looked at. */
const read = Effect.fnUntraced(function* (token: string | null) {
  const [header, claims = "", tag] = String.split(".")(token ?? "");
  assert.strictEqual(tag, yield* tagOf(`${header}.${claims}`));
  assert.strictEqual((yield* partOf(header))["alg"], "HS512");
  return yield* partOf(claims);
});

/** Opens the module with a Duo that says something of whoever comes back, with the nonce that they left with. */
const opening = Effect.fnUntraced(function* (says: Claims = {}, health: Claims = { stat: "OK", response: {} }) {
  const context = yield* Effect.context<Mac.Mac>();
  const kept = { nonce: "" };
  const { opened, received } = yield* open(
    duo,
    settings,
    Effect.fnUntraced(
      function* ({ body, url }: Received) {
        const form = new URLSearchParams(body);
        const { aud, exp, iat, iss, jti, sub } = yield* read(form.get("client_assertion"));
        assert.deepStrictEqual([iss, sub, aud], [settings.clientId, settings.clientId, url.href]);
        assert.isAtMost(Number(exp) - Number(iat), 300);
        assert.match(yield* Schema.decodeUnknownEffect(Schema.String)(jti), /^\w{16,}$/);
        if (url.pathname === "/oauth/v1/health_check") return json(health);
        if (form.get("code") !== "the-code") return { status: 400, body: yield* written({ error: "invalid_grant" }) };
        const claims = {
          iss: url.href,
          aud: settings.clientId,
          sub: holder,
          preferred_username: holder,
          iat: 0,
          exp: 300,
          nonce: kept.nonce,
          auth_result: { result: "allow", status: "allow", status_msg: "Login Successful" },
          ...says,
        };
        return json({ id_token: yield* signed(claims), access_token: "A", token_type: "Bearer", expires_in: 300 });
      },
      Effect.orDie,
      Effect.provideContext(context),
    ),
  );
  if (opened.shape !== "visit") return yield* Effect.die("It has pages of its own.");
  /** Leaves for Duo, and comes back with something in the address. */
  const visit = Effect.fnUntraced(function* (
    answer: Readonly<Record<string, string>> = { duo_code: "the-code", state },
  ) {
    const left = yield* opened.depart({ holder, state, back });
    kept.nonce = Redacted.value(left.kept);
    return yield* Effect.match(opened.arrive({ holder, back, kept: left.kept, answer }), {
      onFailure: ({ detail, reason }): boolean | string => `${reason}: ${detail}`,
      onSuccess: (isThem): boolean | string => isThem,
    });
  });
  return { opened, received, visit };
});

/** What comes of a visit of which Duo says something. */
const saying = (says: Claims) => Effect.flatMap(opening(says), ({ visit }) => visit());

layer(Layer.merge(database(), crypto))("Duo", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("sends somebody to its pages by the address with which they sign in", () =>
    Effect.gen(function* () {
      const { opened } = yield* opening();
      const { kept, url } = yield* opened.depart({ holder, state, back });
      assert.strictEqual(`${url.origin}${url.pathname}`, `${root}/oauth/v1/authorize`);
      const { nonce, ...claims } = yield* read(url.searchParams.get("request"));
      assert.strictEqual(nonce, Redacted.value(kept));
      assert.deepStrictEqual(claims, {
        response_type: "code",
        scope: "openid",
        iss: settings.clientId,
        aud: root,
        client_id: settings.clientId,
        redirect_uri: back.href,
        state,
        duo_uname: holder,
        use_duo_code_attribute: true,
        exp: 300,
      });
    }),
  );

  it.effect("believes only what Duo says of them, and of this visit", () =>
    Effect.gen(function* () {
      assert.isTrue(yield* saying({}));
      assert.isTrue(yield* saying({ preferred_username: "ADA@example.com" }));
      assert.isFalse(yield* saying({ auth_result: { result: "deny" } }));
      assert.isFalse(yield* saying({ preferred_username: "eve@example.com" }));
      assert.isFalse(yield* saying({ nonce: "of another visit" }));
      for (const says of [{ iss: "https://evil.example" }, { aud: "somebody else" }, { exp: -61 }]) {
        assert.match(`${yield* saying(says)}`, /^Refused: /);
      }
    }),
  );

  it.effect("lets nobody in with an address that somebody has written", () =>
    Effect.gen(function* () {
      const { received, visit } = yield* opening();
      assert.isFalse(yield* visit({ state }));
      assert.isFalse(yield* visit({ duo_code: "guessed", state }));
      const asked = yield* received;
      assert.strictEqual(Array.filter(asked, ({ url }) => url.pathname === "/oauth/v1/token").length, 1);
    }),
  );

  it.effect("sends nobody there while Duo does not know wsctl", () =>
    Effect.gen(function* () {
      const problem = {
        stat: "FAIL",
        code: 40002,
        message: "invalid_client",
        message_detail: "Failed to verify signature.",
      };
      const { opened } = yield* opening({}, problem);
      const { detail } = yield* Effect.flip(opened.depart({ holder, state, back }));
      assert.strictEqual(detail, "Failed to verify signature.");
      assert.strictEqual((yield* Effect.flip(opened.trial ?? Effect.void)).detail, detail);
    }),
  );
});
