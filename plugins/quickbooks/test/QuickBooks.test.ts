import { assert, layer } from "@effect/vitest";
import { Domain, type Exporter, Money } from "@nmnmcc/wsctl/plugin";
import { bill, buyer, database, open, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Record, Result } from "effect";

import plugin from "../src/index.ts";
import { quickbooks } from "../src/QuickBooks.ts";

const amount = (value: number) => Money.Amount.Amount.make(value);

const rowsOf = (written: Exporter.Written) =>
  Effect.map(open(quickbooks, {}), ({ opened: { columns, rows } }) =>
    Result.map(
      rows(written, buyer),
      Array.map((row) => Record.fromEntries(Array.zip(columns, row))),
    ),
  );

/** What is charged, and by what rate. */
const shortOf = (written: Exporter.Written) =>
  Effect.map(rowsOf(written), Result.map(Array.map((row) => [row["ItemAmount"], row["ItemTaxCode"]])));

layer(database())("Files for QuickBooks Online", (it) => {
  it("load, with their words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("have what is charged with its tax", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* rowsOf(bill),
        Result.succeed([
          {
            InvoiceNo: "2026-0042",
            Customer: "Rechen GmbH (1001)",
            InvoiceDate: "04/03/2026",
            DueDate: "18/03/2026",
            ItemDescription: "2026-0042",
            ItemAmount: "119.00",
            ItemTaxCode: "19%",
            Currency: "EUR",
            Memo: "",
          },
        ]),
      );
    }),
  );

  it.effect("tell the taxes of other countries, what the buyer owes the tax for, and what has none", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* shortOf({ ...bill, taxedIn: Domain.CountryCode.make("AT"), untaxed: amount(3_00) }),
        Result.succeed([
          ["119.00", "AT 19%"],
          ["3.00", "No tax"],
        ]),
      );
      assert.deepStrictEqual(
        yield* shortOf({
          ...bill,
          isReverseCharge: true,
          taxed: [{ percent: 0, amount: amount(100_00), tax: amount(0) }],
        }),
        Result.succeed([["100.00", "Reverse charge"]]),
      );
    }),
  );

  it.effect("have no credit note, no tax of nobody knows where, and none that would be computed differently", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* shortOf({ ...bill, kind: "credit_note" }), Result.fail("correction"));
      assert.deepStrictEqual(yield* shortOf({ ...bill, taxedIn: null }), Result.fail("unplaced"));
      assert.deepStrictEqual(
        yield* shortOf({ ...bill, taxed: [{ percent: 19, amount: amount(100_00), tax: amount(19_04) }] }),
        Result.fail("rounding"),
      );
    }),
  );
});
