/** YubiCloud, which a function plays: it looks at the signature, knows the codes of one key, and signs what it says. */
import { assert, layer } from "@effect/vitest";
import { database, open, problemsOf, type Received } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Layer, Order, Record, Redacted, Result, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";

import plugin from "../src/index.ts";
import { yubikey } from "../src/YubiKey.ts";

const settings = { audience: "everyone", clientId: "1851", secret: "oBVbNt7IZehZGR99rvq8d6RZ1DM=" };
const number = "cccjgjgkhcbb";
const good = `${number}irdrfdnlnghhfgrtnnlgedjlftrbdeut`;

const crypto = Layer.provideMerge(Mac.layerWebCrypto, SecureRandom.layerWebCrypto);

const byName = Order.mapInput(Order.String, ([name]: readonly [string, string]) => name);

/** Signs values in the order of their names. */
const signatureOf = Effect.fnUntraced(function* (values: Readonly<Record<string, string>>, secret: string) {
  const mac = yield* Mac.Mac;
  const key = yield* Mac.key(Mac.hmacSha1, Result.getOrThrow(Base64.decode(secret)));
  const pairs = Array.map(Array.sort(Record.toEntries(values), byName), ([name, value]) => `${name}=${value}`);
  return Base64.encode(yield* mac.sign(key, new TextEncoder().encode(Array.join(pairs, "&"))));
});

interface Changes {
  /** With what YubiCloud signs. */
  readonly secret?: string;
  readonly otp?: string;
  readonly nonce?: string;
}

/** Opens the module with a YubiCloud that has something to say of every code. */
const opening = Effect.fnUntraced(function* (
  status: string,
  changes: Changes = {},
  entered: Partial<typeof settings> = {},
) {
  const context = yield* Effect.context<Mac.Mac>();
  const answer = Effect.fnUntraced(
    function* ({ url }: Received) {
      const { h, ...asked } = Record.fromEntries(url.searchParams);
      const isKnown = asked["id"] === settings.clientId;
      const isSigned = h === (yield* signatureOf(asked, settings.secret));
      const { nonce = "", otp = "" } = { ...asked, ...changes };
      const values = {
        t: "2026-03-04T05:06:07Z0123",
        otp,
        nonce,
        sl: "100",
        status: isKnown ? (isSigned ? status : "BAD_SIGNATURE") : "NO_SUCH_CLIENT",
      };
      const signature = yield* signatureOf(values, changes.secret ?? settings.secret);
      const lines = Array.map(Record.toEntries({ h: signature, ...values }), ([name, value]) => `${name}=${value}`);
      return { body: `${Array.join(lines, "\r\n")}\r\n\r\n`, headers: { "content-type": "text/plain" } };
    },
    Effect.orDie,
    Effect.provideContext(context),
  );
  const { opened, received } = yield* open(yubikey, { ...settings, ...entered }, answer);
  return opened.shape === "code" ? { opened, received } : yield* Effect.die("It looks at codes.");
});

const show = (code: string) => ({ email: "ada@example.com", code: Redacted.make(code) });

/** What comes of a code, or in words why nobody knows. */
const outcome = Effect.fnUntraced(function* (code: string, status: string, changes?: Changes) {
  const { opened } = yield* opening(status, changes);
  return yield* Effect.match(opened.whose(show(code)), {
    onFailure: ({ detail, reason }) => `${reason}: ${detail}`,
    onSuccess: (holder) => holder,
  });
});

/** What comes of a trial with other settings. */
const trying = Effect.fnUntraced(function* (entered: Partial<typeof settings>) {
  const { opened } = yield* opening("BAD_OTP", {}, entered);
  return yield* Effect.match(opened.trial ?? Effect.void, {
    onFailure: ({ detail }) => detail,
    onSuccess: () => "works",
  });
});

layer(Layer.merge(database(), crypto))("YubiKey", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("knows a key by its number, however the code was typed", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* outcome(good, "OK"), number);
      assert.strictEqual(yield* outcome(` ${String.toUpperCase(good)}\n`, "OK"), number);
    }),
  );

  it.effect("takes no code that YubiCloud has seen or does not know", () =>
    Effect.gen(function* () {
      const statuses = ["BAD_OTP", "REPLAYED_OTP", "REPLAYED_REQUEST"];
      assert.deepStrictEqual(yield* Effect.forEach(statuses, (status) => outcome(good, status)), [null, null, null]);
    }),
  );

  it.effect("asks nobody about what is no code of a key", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* opening("OK");
      const all = ["", "123456", String.slice(1)(good), `${good}c`, `${good}&status=OK`, String.repeat(44)("a")];
      const holders = yield* Effect.forEach(all, (code) => opened.whose(show(code)));
      assert.isTrue(Array.every(holders, (holder) => holder === null));
      assert.deepStrictEqual(yield* received, []);
    }),
  );

  it.effect("believes nothing that YubiCloud has not signed for this very question", () =>
    Effect.gen(function* () {
      const foreign = "Unreachable: The answer does not come from YubiCloud.";
      assert.strictEqual(yield* outcome(good, "OK", { secret: "c29tZWJvZHkgZWxzZQ==" }), foreign);
      assert.strictEqual(yield* outcome(good, "OK", { nonce: "0123456789abcdef" }), foreign);
      assert.strictEqual(yield* outcome(good, "OK", { otp: `${number}${String.repeat(32)("c")}` }), foreign);
    }),
  );

  it.effect("says why it knows nothing", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* outcome(good, "BACKEND_ERROR"), "Unreachable: YubiCloud says BACKEND_ERROR.");
    }),
  );

  it.effect("tries whether the client ID and the secret key belong together", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* trying({}), "works");
      assert.strictEqual(yield* trying({ clientId: "7" }), "YubiCloud does not know the client ID.");
      const foreign = { secret: "c29tZWJvZHkgZWxzZQ==" };
      assert.strictEqual(yield* trying(foreign), "The secret key is not that of the client ID.");
    }),
  );
});
