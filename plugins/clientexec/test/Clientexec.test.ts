import { assert, describe, it } from "@effect/vitest";
import { json, problemsOf, reading } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, type Schema, String } from "effect";

import clientexec from "../src/index.ts";

const { clientexec: importer } = clientexec.provides.importers ?? {};
assert(importer);

const settings = { address: "https://billing.example.com/billing", key: "a key" };

const user = {
  id: 7,
  first_name: "Ada",
  last_name: "Lovelace",
  status: "1",
  currency: "EUR",
  email: "ada@engine.example",
};
const answers: Readonly<Record<string, Schema.Json>> = {
  users: [user],
  "users/7": user,
  "user-statuses": [{ id: 1, name: "Active", is_active: true }],
};
const pathOf = (url: URL): string => String.replace("/billing/api/v3/", "")(url.pathname);

describe("The reader of Clientexec", () => {
  it("can be loaded", () => {
    assert.deepStrictEqual(problemsOf(clientexec), []);
  });

  it.effect("asks only what changes nothing, and brings who is there", () =>
    Effect.gen(function* () {
      const { received, taken } = yield* reading(importer, settings, ({ url }) =>
        json({ success: true, data: answers[pathOf(url)] ?? [] }),
      );
      for (const { headers, isVerified, method, url } of received) {
        assert.strictEqual(method, "GET");
        assert.match(url.pathname, /^\/billing\/api\/v3\/[\w/-]+$/);
        assert.isTrue(isVerified);
        assert.deepInclude(headers, { "x-api-key": "a key" });
        assert.notInclude(url.href, "key");
      }
      assert.deepInclude(taken.lines.customers?.[0], {
        id: "7",
        name: "Ada Lovelace",
        currency: "EUR",
        status: "active",
      });
      // What they have paid in advance is not told, so it is not said that it is nothing.
      assert.notProperty(taken.lines.customers?.[0], "credit");
      assert.strictEqual(taken.told.passwords, 1);
    }),
  );

  it.effect("says why it was not let in", () =>
    Effect.gen(function* () {
      const error = { code: 401, message: "Invalid API key" };
      const refusal = reading(importer, settings, () => json({ success: false, error }, 401));
      const { detail, reason } = yield* Effect.flip(refusal);
      assert.deepStrictEqual([reason, detail], ["Refused", "currencies: Invalid API key"]);
    }),
  );

  it.effect("says that there is none if a page answers", () =>
    Effect.gen(function* () {
      const page = { status: 200, headers: { "content-type": "text/html" }, body: "<html>Welcome</html>" };
      const { reason } = yield* Effect.flip(reading(importer, settings, () => page));
      assert.strictEqual(reason, "Unreachable");
    }),
  );
});
