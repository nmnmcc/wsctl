import { assert, describe, it } from "@effect/vitest";
import { json, problemsOf, reading } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, Record } from "effect";

import whmcs from "../src/index.ts";

const { whmcs: importer } = whmcs.provides.importers ?? {};
assert(importer);

const settings = {
  address: "https://billing.example.com/panel",
  identifier: "one",
  secret: "a secret",
  accessKey: "a key",
};

const client = { id: 7, email: "ada@example.com", firstname: "Ada", lastname: "Lovelace", status: "Active" };

/** An installation with one customer, who has nothing. Whatever else it is asked for is an empty list. */
const answers: Readonly<Record<string, object>> = {
  GetClients: { totalresults: 1, clients: { client: [client] } },
  GetClientsDetails: { client },
};

describe("The reader of WHMCS", () => {
  it("can be loaded", () => {
    assert.deepStrictEqual(problemsOf(whmcs), []);
  });

  it.effect("asks only what changes nothing, and brings who is there", () =>
    Effect.gen(function* () {
      const { received, taken } = yield* reading(importer, settings, ({ body }) =>
        json({ result: "success", totalresults: 0, ...answers[new URLSearchParams(body).get("action") ?? ""] }),
      );
      for (const { body, isVerified, url } of received) {
        const asked = Record.fromEntries(new URLSearchParams(body));
        assert.strictEqual(url.href, "https://billing.example.com/panel/includes/api.php");
        assert.isTrue(isVerified);
        assert.match(asked["action"] ?? "", /^Get/);
        assert.deepInclude(asked, { identifier: "one", secret: "a secret", accesskey: "a key" });
      }
      assert.deepInclude(taken.lines.customers?.[0], { id: "7", email: "ada@example.com", name: "Ada Lovelace" });
      assert.strictEqual(taken.plan.source, "whmcs");
      assert.strictEqual(taken.told.passwords, 1);
    }),
  );

  it.effect("says why it was not let in", () =>
    Effect.gen(function* () {
      const refusal = reading(importer, settings, () =>
        json({ result: "error", message: "Invalid IP 192.0.2.1" }, 403),
      );
      const { detail, reason } = yield* Effect.flip(refusal);
      assert.deepStrictEqual([reason, detail], ["Refused", "GetClientGroups: Invalid IP 192.0.2.1"]);
    }),
  );
});
