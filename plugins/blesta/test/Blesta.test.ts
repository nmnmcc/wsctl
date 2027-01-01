import { assert, describe, it } from "@effect/vitest";
import { json, problemsOf, reading } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, type Schema, String } from "effect";

import blesta from "../src/index.ts";

const { blesta: importer } = blesta.provides.importers ?? {};
assert(importer);

const settings = {
  address: "https://billing.example.com/index.php",
  identifier: "a user",
  secret: "a key",
  company: "",
};

const client = { id: 7, first_name: "Ada", last_name: "Lovelace", settings: { default_currency: "EUR" } };
const answers: Readonly<Record<string, Schema.Json>> = {
  "companies/getAll": [{ id: 1, name: "Harbour" }],
  "clients/getListCount": 1,
  "clients/getList": [client],
  "clients/get": client,
  "transactions/getTotalCredit": 2.5,
  "transactions/getListCount": 0,
  "coupons/getListCount": 0,
};
const methodOf = (url: URL): string => String.replace(/^.*\/api\/(.*)\.json$/, "$1")(url.pathname);

describe("The reader of Blesta", () => {
  it("can be loaded", () => {
    assert.deepStrictEqual(problemsOf(blesta), []);
  });

  it.effect("asks only what changes nothing, and brings who is there", () =>
    Effect.gen(function* () {
      const { received, taken } = yield* reading(importer, settings, ({ url }) =>
        // What is not there is `false`.
        json({ response: answers[methodOf(url)] ?? false }),
      );
      for (const { headers, isVerified, method, url } of received) {
        assert.strictEqual(method, "GET");
        assert.match(url.pathname, /^\/index\.php\/api\/[\w.]+\/(?:get\w+|get|isInstalled)\.json$/);
        assert.isTrue(isVerified);
        assert.deepInclude(headers, { "blesta-api-user": "a user", "blesta-api-key": "a key" });
        assert.notInclude(url.href, "key");
      }
      assert.deepInclude(taken.lines.customers?.[0], { id: "7", name: "Ada Lovelace", currency: "EUR", credit: "2.5" });
      assert.strictEqual(taken.plan.source, "blesta");
      // It tells no passwords at all.
      assert.strictEqual(taken.told.passwords, 1);
    }),
  );

  it.effect("says why it was not let in", () =>
    Effect.gen(function* () {
      const message = "The authorization details given appear to be invalid.";
      const refusal = reading(importer, settings, () => json({ message }, 401));
      const { detail, reason } = yield* Effect.flip(refusal);
      assert.deepStrictEqual([reason, detail], ["Refused", `companies/getAll: ${message}`]);
    }),
  );
});
