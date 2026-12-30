import { assert, layer } from "@effect/vitest";
import { database, json, open, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect } from "effect";

import plugin from "../src/index.ts";
import { turnstile } from "../src/Turnstile.ts";

layer(database())("Cloudflare Turnstile", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("is asked about a token with its secret", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* open(turnstile, { siteKey: "site", secret: "s3cret" }, () =>
        json({ success: true }),
      );
      assert.isTrue(yield* opened.verify({ token: "T", ip: "192.0.2.1" }));
      const [asked] = yield* received;
      assert.strictEqual(asked?.url.href, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
      const form = new URLSearchParams(asked?.body);
      assert.deepStrictEqual(
        Array.map(["secret", "response", "remoteip", "sitekey"], (name) => form.get(name)),
        ["s3cret", "T", "192.0.2.1", "site"],
      );
    }),
  );
});
