import { assert, describe, it } from "@effect/vitest";
import { json, problemsOf, reading } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, String } from "effect";

import fossbilling from "../src/index.ts";

const { fossbilling: importer } = fossbilling.provides.importers ?? {};
assert(importer);

const settings = { address: "https://billing.example.com", key: "a key" };

const client = { id: 7, email: "ada@example.com", first_name: "Ada", last_name: "Lovelace", currency: "EUR" };
const empty = { pages: 0, total: 0, list: [] };

describe("The reader of FOSSBilling", () => {
  it("can be loaded", () => {
    assert.deepStrictEqual(problemsOf(fossbilling), []);
  });

  it.effect("asks only what changes nothing, and brings who is there", () =>
    Effect.gen(function* () {
      const { received, taken } = yield* reading(importer, settings, ({ url }) =>
        json({
          result: String.endsWith("/client/get_list")(url.pathname) ? { pages: 1, total: 1, list: [client] } : empty,
          error: null,
        }),
      );
      for (const { headers, isVerified, url } of received) {
        assert.match(url.pathname, /^\/api\/admin\/\w+(?:\/\w+)?\/\w*get\w*$/);
        assert.isTrue(isVerified);
        assert.match(headers["authorization"] ?? "", /^Basic /);
      }
      assert.deepInclude(taken.lines.customers?.[0], { id: "7", name: "Ada Lovelace", currency: "EUR" });
      assert.strictEqual(taken.plan.source, "fossbilling");
      // It tells no passwords at all.
      assert.strictEqual(taken.told.passwords, 1);
    }),
  );

  it.effect("says why it was not let in", () =>
    Effect.gen(function* () {
      const refusal = reading(importer, settings, () =>
        json({ result: null, error: { message: "Authentication Failed", code: 205 } }, 401),
      );
      const { detail, reason } = yield* Effect.flip(refusal);
      assert.deepStrictEqual([reason, detail], ["Refused", "client/get_list: Authentication Failed"]);
    }),
  );
});
