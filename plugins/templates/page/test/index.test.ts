import { assert, layer } from "@effect/vitest";
import { Ids } from "@nmnmcc/wsctl/plugin";
import { customer, database, hear, problemsOf, run, visit } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import plugin from "../src/index.ts";
import { heldBy } from "../src/points.ts";

const invoiceId = Ids.InvoiceId.make("019b3a5e-0000-7000-8000-00000000002a");

layer(database(new URL("../drizzle", import.meta.url)))("Acme", (it) => {
  it("loads", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("gives a point for a paid invoice, and only one if it hears of it again", () =>
    Effect.gen(function* () {
      const kim = yield* customer("Kim Lee");
      const paid = hear(plugin, { _tag: "InvoicePaid", invoiceId, invoice: "2027-0042" }, { customer: kim });
      yield* paid;
      yield* paid;
      assert.strictEqual(yield* heldBy(kim), 1);
    }),
  );

  it.effect("has staff give more, which the customer sees", () =>
    Effect.gen(function* () {
      const kim = yield* customer("Kim Lee");
      const section = yield* visit(plugin, "held", { customer: kim, record: kim });
      yield* section.does("give", { points: 2 });
      const ranking = yield* visit(plugin, "ranking");
      yield* ranking.does("give", { points: 3 }, kim);
      const own = yield* visit(plugin, "own", { customer: kim });
      assert.deepStrictEqual((yield* own.shown)?.parts, [
        {
          _tag: "Facts",
          name: "sum",
          title: null,
          facts: [{ label: { en: "Points" }, value: { _tag: "Count", value: 5 } }],
        },
      ]);
    }),
  );

  it.effect("has nothing to catch up with where no invoice was paid", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* run(plugin, "catch-up", { points: 1 }), ["Invoices that gave points: 0"]);
    }),
  );
});
