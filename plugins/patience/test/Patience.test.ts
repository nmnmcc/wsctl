import { assert, layer } from "@effect/vitest";
import { Domain } from "@nmnmcc/wsctl/plugin";
import { asked, customer, database, open, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import plugin from "../src/index.ts";
import { regulars } from "../src/Regulars.ts";
import { weekends } from "../src/Weekends.ts";

layer(database())("Patience", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("waits over a weekend, and on no other day", () =>
    Effect.gen(function* () {
      const daysOf = Effect.fnUntraced(function* (weekend: string) {
        const { opened } = yield* open(weekends, { weekend });
        // From a Thursday to a Monday.
        return yield* Effect.forEach(["06", "07", "08", "09", "10"], (date) =>
          Effect.map(
            opened.decide("Suspension", { ...asked.Suspension, today: Domain.CalendarDate.make(`2025-02-${date}`) }),
            (answer) => answer?.until ?? null,
          ),
        );
      });
      assert.deepStrictEqual(yield* daysOf("saturday"), [null, null, "2025-02-10", "2025-02-10", null]);
      assert.deepStrictEqual(yield* daysOf("friday"), [null, "2025-02-09", "2025-02-09", null, null]);
    }),
  );

  it.effect("gives nobody more time who has paid nothing yet, or for what is due on no day", () =>
    Effect.gen(function* () {
      const { opened } = yield* open(regulars, { paid: 1, days: 30 });
      const party = { ...asked.LateFee.party, customer: yield* customer("Ada Lovelace") };
      assert.strictEqual(yield* opened.decide("LateFee", { ...asked.LateFee, party }), null);
      assert.strictEqual(yield* opened.decide("Suspension", { ...asked.Suspension, party, dueOn: null }), null);
      assert.strictEqual(yield* opened.decide("Cart", { ...asked.Cart, party }), null);
    }),
  );
});
