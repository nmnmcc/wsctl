/** The protocol by which most services check a token: what their answers mean. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schema } from "effect";

import * as Captcha from "#plugin/Captcha";
import * as Setting from "#plugin/Setting";
import { database, json, open, type Reply } from "#plugin/Testing";

const gate = Captcha.make({
  settings: Schema.Struct({ siteKey: Setting.Line, secret: Setting.Secret }),
  widget: {
    script: "https://gate.example.com/widget.js",
    name: "gate",
    hosts: ["https://gate.example.com"],
    options: {},
    opens: "itself",
  },
  open: ({ secret, siteKey }) =>
    Captcha.siteverify({ address: "https://gate.example.com/siteverify", secret, siteKey }),
});

const asking = (reply: Reply) => open(gate, { siteKey: "site", secret: "s3cret" }, () => reply);
const wrong = (...codes: ReadonlyArray<string>) => json({ success: false, "error-codes": codes });

/** What comes of a token, or why nothing does. */
const verdictOn = Effect.fnUntraced(function* (reply: Reply) {
  const { opened } = yield* asking(reply);
  return yield* Effect.match(opened.verify({ token: "T", ip: null }), {
    onFailure: ({ reason }) => reason,
    onSuccess: (isGood) => isGood,
  });
});

layer(database())("A service that checks tokens", (it) => {
  it.effect("says what a token is worth, and fails where the token is not to blame", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* verdictOn(json({ success: true })), true);
      assert.strictEqual(yield* verdictOn(json({ success: false })), false);
      assert.strictEqual(yield* verdictOn(wrong("timeout-or-duplicate")), false);
      assert.strictEqual(yield* verdictOn(wrong("invalid-input-response", "invalid-input-secret")), "Refused");
      assert.strictEqual(yield* verdictOn({ ...wrong("missing-input-secret"), status: 400 }), "Refused");
      assert.strictEqual(yield* verdictOn({ status: 503, body: "" }), "Unreachable");
      assert.strictEqual(yield* verdictOn({ status: 403, body: "<html>" }), "Unreachable");
    }),
  );

  it.effect("is told from where somebody comes only if that is known", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(json({ success: true }));
      yield* opened.verify({ token: "T", ip: null });
      yield* opened.verify({ token: "T", ip: "192.0.2.1" });
      const forms = Array.map(yield* received, ({ body }) => new URLSearchParams(body).get("remoteip"));
      assert.deepStrictEqual(forms, [null, "192.0.2.1"]);
    }),
  );

  it.effect("tells with a token that is made up whether its secret is right", () =>
    Effect.gen(function* () {
      const trialOf = Effect.fnUntraced(function* (reply: Reply) {
        const { opened } = yield* asking(reply);
        return yield* Effect.match(opened.trial ?? Effect.void, {
          onFailure: ({ reason }) => reason,
          onSuccess: () => "right",
        });
      });
      assert.strictEqual(yield* trialOf(wrong("invalid-input-response")), "right");
      assert.strictEqual(yield* trialOf(wrong("invalid-input-secret")), "Refused");
    }),
  );
});
