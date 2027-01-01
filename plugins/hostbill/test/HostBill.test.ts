import { assert, describe, it } from "@effect/vitest";
import { json, problemsOf, reading } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, Record } from "effect";

import hostbill from "../src/index.ts";

const { hostbill: importer } = hostbill.provides.importers ?? {};
assert(importer);

const settings = { address: "https://billing.example.com", identifier: "one", secret: "a key" };

const client = { id: "7", email: "ada@example.com", firstname: "Ada", lastname: "Lovelace", currency_id: "0" };

/** An installation with one customer, who has nothing. Whatever else it is asked for is an empty list. */
const answers: Readonly<Record<string, object>> = {
  getCurrencies: { main: { id: "0", code: "EUR" }, currencies: [] },
  getClients: { clients: [client] },
  getClientDetails: { client },
};

describe("The reader of HostBill", () => {
  it("can be loaded", () => {
    assert.deepStrictEqual(problemsOf(hostbill), []);
  });

  it.effect("asks only what changes nothing, and brings who is there", () =>
    Effect.gen(function* () {
      const { received, taken } = yield* reading(importer, settings, ({ body }) =>
        json({ success: true, ...answers[new URLSearchParams(body).get("call") ?? ""] }),
      );
      for (const { body, isVerified, url } of received) {
        const asked = Record.fromEntries(new URLSearchParams(body));
        assert.strictEqual(url.href, "https://billing.example.com/admin/api.php");
        assert.isTrue(isVerified);
        assert.match(asked["call"] ?? "", /^get/);
        assert.deepInclude(asked, { api_id: "one", api_key: "a key" });
      }
      assert.deepInclude(taken.lines.customers?.[0], { id: "7", name: "Ada Lovelace", currency: "EUR" });
      assert.strictEqual(taken.plan.source, "hostbill");
      assert.strictEqual(taken.told.passwords, 1);
    }),
  );

  it.effect("says what it was told instead of an answer", () =>
    Effect.gen(function* () {
      const wrong = reading(importer, settings, () => ({ status: 404, body: "Not found" }));
      const { detail, reason } = yield* Effect.flip(wrong);
      assert.strictEqual(reason, "Unreachable");
      assert.strictEqual(detail, "No HostBill answers at https://billing.example.com/admin/api.php (status 404).");
    }),
  );
});
