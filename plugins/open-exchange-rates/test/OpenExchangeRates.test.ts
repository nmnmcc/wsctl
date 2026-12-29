import { assert, layer } from "@effect/vitest";
import { Domain } from "@nmnmcc/wsctl/plugin";
import { database, json, open, problemsOf, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, HashMap, Option } from "effect";

import plugin from "../src/index.ts";
import { openExchangeRates } from "../src/OpenExchangeRates.ts";

/** The answer of the reference, shortened. */
const answer = {
  disclaimer: "https://openexchangerates.org/terms/",
  license: "https://openexchangerates.org/license/",
  timestamp: 1_449_877_801,
  base: "USD",
  rates: { AED: 3.672538, EUR: 0.910102, KES: 102.2, USD: 1 },
};

const asking = (reply: Reply) => open(openExchangeRates, { appId: "a1b2" }, () => reply);

layer(database())("Open Exchange Rates", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("tells the rates of the day that they are of, to whoever has an app ID", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(json(answer));
      const { day, rates } = yield* opened.latest;
      assert.strictEqual(day, "2015-12-11");
      assert.deepStrictEqual(HashMap.get(rates, Domain.CurrencyCode.make("KES")), Option.some(102.2));
      const [asked] = yield* received;
      assert(asked !== undefined);
      assert.strictEqual(asked.url.href, "https://openexchangerates.org/api/latest.json?prettyprint=false");
      assert.strictEqual(asked.headers["authorization"], "Token a1b2");
    }),
  );

  it.effect("says why it does not answer, and whether to ask again", () =>
    Effect.gen(function* () {
      const reasonOf = Effect.fnUntraced(function* (status: number, message: string) {
        const { opened } = yield* asking(json({ error: true, status, message, description: "It is so." }, status));
        const { detail, reason } = yield* Effect.flip(opened.latest);
        return [reason, detail];
      });
      assert.deepStrictEqual(yield* reasonOf(401, "invalid_app_id"), ["Refused", "invalid_app_id: It is so."]);
      assert.deepStrictEqual(yield* reasonOf(429, "not_allowed"), ["Unreachable", "not_allowed: It is so."]);
    }),
  );
});
