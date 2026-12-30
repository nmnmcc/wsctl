import { assert, layer } from "@effect/vitest";
import { asked, database, open, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, Number } from "effect";

import plugin, { steps } from "../src/index.ts";

layer(database())("Rising commissions", (it) => {
  it("load, with their words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("say nothing before the first step, nor of a renewal that is to earn as it did", () =>
    Effect.gen(function* () {
      const earned = Effect.fnUntraced(function* (from: number, renewals: boolean, isRenewal: boolean) {
        const { opened } = yield* open(steps, { steps: `${from} 25`, renewals });
        const answer = yield* opened.decide("Commission", { ...asked.Commission, isRenewal });
        return answer && { amount: Number.sum(answer.earned, 0), why: answer.reason.en };
      });
      assert.strictEqual(yield* earned(2, true, false), null);
      assert.deepStrictEqual(yield* earned(1, false, false), { amount: 250, why: "25% from 1 referred services on" });
      assert.strictEqual(yield* earned(1, false, true), null);
      assert.deepStrictEqual(yield* earned(1, true, true), { amount: 250, why: "25% from 1 referred services on" });
    }),
  );
});
