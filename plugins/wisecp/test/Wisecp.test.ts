import { assert, describe, it } from "@effect/vitest";
import { json, problemsOf, reading } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, type Schema, String } from "effect";

import wisecp from "../src/index.ts";

const { wisecp: importer } = wisecp.provides.importers ?? {};
assert(importer);

const settings = { address: "https://billing.example.com", key: "a key" };

const client = { id: 7, full_name: "Ada Lovelace", status: "active", currency_id: 2, email: "ada@engine.example" };
const answers: Readonly<Record<string, Schema.Json>> = {
  clients: [client],
  "clients/7": client,
  "financial/currencies": [{ id: 2, code: "EUR", status: "active", rate: 1 }],
};
const pathOf = (url: URL): string => String.replace("/api/v1/admin/", "")(url.pathname);

describe("The reader of WISECP", () => {
  it("can be loaded", () => {
    assert.deepStrictEqual(problemsOf(wisecp), []);
  });

  it.effect("asks only what changes nothing, and brings who is there", () =>
    Effect.gen(function* () {
      const { received, taken } = yield* reading(importer, settings, ({ url }) =>
        json({ data: answers[pathOf(url)] ?? [], meta: { total: pathOf(url) === "clients" ? 1 : 0 } }),
      );
      for (const { headers, isVerified, method, url } of received) {
        assert.strictEqual(method, "GET");
        assert.match(url.pathname, /^\/api\/v1\/admin\/[\w/-]+$/);
        assert.isTrue(isVerified);
        assert.deepInclude(headers, { authorization: "Bearer a key" });
        assert.notInclude(url.href, "key");
      }
      assert.deepInclude(taken.lines.customers?.[0], { id: "7", name: "Ada Lovelace", currency: "EUR" });
      assert.strictEqual(taken.plan.source, "wisecp");
      assert.strictEqual(taken.told.passwords, 1);
    }),
  );

  it.effect("says why it was not let in", () =>
    Effect.gen(function* () {
      const error = { code: "audience_mismatch", message: "This key belongs to the client surface." };
      const refusal = reading(importer, settings, () => json({ error }, 403));
      const { detail, reason } = yield* Effect.flip(refusal);
      assert.deepStrictEqual([reason, detail], ["Refused", `settings/localisation: ${error.message}`]);
    }),
  );
});
