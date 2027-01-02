import { assert, layer } from "@effect/vitest";
import { type Bookkeeper, Domain, type Exporter, Money } from "@nmnmcc/wsctl/plugin";
import { bill, buyer, database, open, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Record, Result, Struct } from "effect";

import plugin from "../src/index.ts";
import { xero } from "../src/Xero.ts";

const amount = (value: number) => Money.Amount.Amount.make(value);
const britain = Domain.CountryCode.make("GB");

/** An invoice of a company in the United Kingdom for one in Germany, with the tax of the seller. */
const british: Exporter.Written = {
  ...bill,
  taxed: [{ percent: 20, amount: amount(100_00), tax: amount(20_00) }],
  total: amount(120_00),
  currency: { code: Domain.CurrencyCode.make("GBP"), decimals: 2 },
  taxedIn: britain,
  seller: britain,
};

const settings = {
  account: "200",
  dates: "dayFirst",
  rates: "20 20% (VAT on Income)\n5 5% (VAT on Income)\nFR 20 France 20%",
  untaxed: "No VAT",
  reverseCharge: "",
} as const;

/** The rows of a document by the titles of their columns, without what is empty. */
const rowsOf = (
  written: Exporter.Written,
  chosen: Partial<Record.ReadonlyRecord<keyof typeof settings, string>> = {},
) =>
  Effect.map(open(xero, { ...settings, ...chosen }), ({ opened: { columns, rows } }) =>
    Result.map(
      rows(written, buyer),
      Array.map((row) => {
        assert.strictEqual(row.length, columns.length);
        return Record.filter(Record.fromEntries(Array.zip(columns, row)), (field) => field !== "");
      }),
    ),
  );

/** What changes from document to document. */
const shortOf = (
  written: Exporter.Written,
  chosen: Partial<Record.ReadonlyRecord<keyof typeof settings, string>> = {},
) =>
  Effect.map(
    rowsOf(written, chosen),
    Result.map(Array.map((row) => Array.map(["*UnitAmount", "*TaxType", "TaxAmount"], (title) => row[title] ?? ""))),
  );

const withTax = (...taxed: Bookkeeper.Bill["taxed"]) => ({ ...british, taxed });

layer(database())("Files for Xero", (it) => {
  it("load, with their words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("have who buys with the number, where they are, and what is charged", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* rowsOf(british),
        Result.succeed([
          {
            "*ContactName": "Rechen GmbH (1001)",
            EmailAddress: "ada@example.com",
            POAddressLine1: "Unter den Linden 1",
            POCity: "Berlin",
            POPostalCode: "10117",
            POCountry: "Germany",
            "*InvoiceNumber": "2026-0042",
            "*InvoiceDate": "04/03/2026",
            "*DueDate": "18/03/2026",
            "*Description": "2026-0042",
            "*Quantity": "1",
            "*UnitAmount": "100.00",
            "*AccountCode": "200",
            "*TaxType": "20% (VAT on Income)",
            TaxAmount: "20.00",
            Currency: "GBP",
          },
        ]),
      );
    }),
  );

  it.effect("have the month first where that is the custom", () =>
    Effect.map(rowsOf(british, { dates: "monthFirst" }), (rows) => {
      const [row] = Result.getOrElse(rows, () => []);
      assert.strictEqual(row?.["*InvoiceDate"], "03/04/2026");
    }),
  );

  it.effect("have a row for each rate and for what is not taxed", () =>
    Effect.gen(function* () {
      const mixed = {
        ...withTax(
          { percent: 20, amount: amount(100_00), tax: amount(20_00) },
          { percent: 5, amount: amount(10_00), tax: amount(50) },
        ),
        untaxed: amount(3_00),
      };
      assert.deepStrictEqual(
        yield* shortOf(mixed),
        Result.succeed([
          ["100.00", "20% (VAT on Income)", "20.00"],
          ["10.00", "5% (VAT on Income)", "0.50"],
          ["3.00", "No VAT", "0.00"],
        ]),
      );
      assert.deepStrictEqual(
        yield* shortOf({ ...withTax(), total: amount(0) }),
        Result.succeed([["0.00", "No VAT", "0.00"]]),
      );
    }),
  );

  it.effect("take back with negative amounts, and name the invoice", () =>
    Effect.gen(function* () {
      const back = { ...british, kind: "credit_note", number: "C-7", corrects: british.number, dueOn: null } as const;
      assert.deepStrictEqual(yield* shortOf(back), Result.succeed([["-100.00", "20% (VAT on Income)", "-20.00"]]));
      const [row = {}] = Result.getOrElse(yield* rowsOf(back), () => []);
      assert.deepStrictEqual(Struct.pick(row, ["*InvoiceNumber", "Reference", "*DueDate"]), {
        "*InvoiceNumber": "C-7",
        Reference: "2026-0042",
        "*DueDate": "04/03/2026",
      });
    }),
  );

  it.effect("have the rates of other countries by their own names, and none that nobody has named", () =>
    Effect.gen(function* () {
      const france = Domain.CountryCode.make("FR");
      assert.deepStrictEqual(
        yield* shortOf({ ...british, taxedIn: france }),
        Result.succeed([["100.00", "France 20%", "20.00"]]),
      );
      const unplaced = Result.fail("unplaced" as const);
      assert.deepStrictEqual(yield* shortOf({ ...british, taxedIn: Domain.CountryCode.make("IT") }), unplaced);
      assert.deepStrictEqual(yield* shortOf({ ...british, taxedIn: null }), unplaced);
      assert.deepStrictEqual(
        yield* shortOf(withTax({ percent: 17.5, amount: amount(100_00), tax: amount(17_50) })),
        unplaced,
      );
    }),
  );

  it.effect("have what a buyer owes the tax for, if that has a name", () =>
    Effect.gen(function* () {
      const owed = { ...withTax({ percent: 0, amount: amount(100_00), tax: amount(0) }), isReverseCharge: true };
      assert.deepStrictEqual(yield* shortOf(owed), Result.fail("unplaced"));
      assert.deepStrictEqual(
        yield* shortOf(owed, { reverseCharge: "Zero Rated EC Services" }),
        Result.succeed([["100.00", "Zero Rated EC Services", "0.00"]]),
      );
    }),
  );
});
