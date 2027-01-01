/** The files in the formats of plugins, for programs for accounting that let no other program in. */
import { assert, describe, it, layer } from "@effect/vitest";
import { Array, Effect, Stream, String } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { NotFound } from "#domain/Errors";
import type { CustomerId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import * as BookFiles from "#server/BookFiles";
import * as Corrections from "#server/Corrections";
import * as Erasure from "#server/Erasure";
import * as Invoices from "#server/Invoices";
import * as Modules from "#server/Modules";
import { inquiry } from "#server/Operation";

import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const january = { from: CalendarDate.make("2025-01-01"), until: CalendarDate.make("2025-01-31") };
const xero = ModuleName.make("xero");
const quickbooks = ModuleName.make("quickbooks");

const settings = {
  account: "200",
  dates: "dayFirst",
  rates: "20 20% (VAT on Income)",
  untaxed: "No VAT",
  reverseCharge: "",
};

const inUse = Effect.andThen(
  Modules.save("exporter", { name: xero, enabled: true, settings }),
  Modules.save("exporter", { name: quickbooks, enabled: true, settings: {} }),
);

const work = (id: CustomerId, amount = 100_00, isTaxed = true) =>
  World.onAccount(
    id,
    Invoices.raise({
      lines: [
        { kind: "manual", description: "Work", amount: Amount.Amount.make(amount), taxable: isTaxed, taxClassId: null },
      ],
      due: World.begin,
    }),
  );

/** The rows of a file, and its name. */
const read = (program: ModuleName, filter: Parameters<typeof BookFiles.file>[1] = january) =>
  inquiry(
    Effect.flatMap(BookFiles.file(program, filter), (file) =>
      Effect.map(Stream.mkUint8Array(file.content), (bytes) => ({ name: file.name, bytes })),
    ),
  ).pipe(
    Effect.map(({ bytes, name }) => ({
      name,
      lines: Array.filter(String.split(new TextDecoder().decode(bytes), /\r?\n/u), String.isNonEmpty),
    })),
  );

layer(World.layer, { buildPerTest: true })("Files for programs for accounting", (test) => {
  test.effect("have the documents without any accounts here, and say what they lack and why", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* inquiry(BookFiles.view(january)), []);
      assert.deepStrictEqual(yield* Effect.flip(read(xero)), new NotFound());
      yield* inUse;
      yield* World.setRules({ companyAddress: addressIn("GB"), taxes: true });
      yield* World.addTax("GB", 20_000);
      yield* World.addTax("FR", 21_000);
      const near = yield* World.addCustomer("Ada Lovelace", { address: addressIn("GB") });
      const far = yield* World.addCustomer("Grace Hopper", { address: addressIn("FR") });
      const invoice = yield* work(near.id);
      yield* work(far.id);
      yield* World.onAccount(near.id, Corrections.creditAmount(invoice, Amount.Amount.make(12_00), "Too much"));

      const seen = yield* inquiry(BookFiles.view(january));
      assert.deepStrictEqual(
        Array.map(seen, ({ documents, omissions, omitted, program }) => ({
          program,
          documents,
          omissions,
          omitted: Array.map(omitted, ({ amount, kind, reason }) => [kind, amount.amount, reason]),
        })),
        [
          { program: xero, documents: 2, omissions: 1, omitted: [["Invoiced", 121_00, "unplaced"]] },
          { program: quickbooks, documents: 2, omissions: 1, omitted: [["Credited", -12_00, "correction"]] },
        ],
      );

      const { lines, name } = yield* read(xero);
      assert.strictEqual(name, "xero-2025-01-01-2025-01-31.csv");
      assert.strictEqual(lines.length, 3);
      assert.include(lines[0], "*ContactName,EmailAddress");
      assert.include(lines[1], `Ada Lovelace (${near.number})`);
      assert.include(lines[1], ",1,100.00,,200,20% (VAT on Income),20.00,");
      assert.include(lines[2], ",1,-10.00,,200,20% (VAT on Income),-2.00,");

      const other = yield* read(quickbooks);
      assert.include(other.lines[2], ",121.00,FR 21%,");
      // Before the first document there is nothing but the titles.
      const before = { from: CalendarDate.make("2024-01-01"), until: CalendarDate.make("2024-12-31") };
      assert.strictEqual((yield* read(quickbooks, before)).lines.length, 1);
    }),
  );

  test.effect(
    "have what is in the documents of somebody who was erased, and no names that do anything in a spreadsheet",
    () =>
      Effect.gen(function* () {
        yield* inUse;
        const erased = yield* World.addCustomer("Ada Lovelace");
        const trick = yield* World.addCustomer('=HYPERLINK("https://example.com")');
        yield* work(erased.id, 100_00, false);
        yield* work(trick.id, 100_00, false);
        yield* World.onAccount(erased.id, Erasure.erase(true));
        const { lines } = yield* read(xero);
        assert.include(lines[1], `(${erased.number})`);
        assert.include(lines[2], `"'=HYPERLINK(""https://example.com"") (${trick.number})"`);
      }),
  );
});

/** Documents with so many rows, each of which says where it belongs. */
const rows = (...sizes: ReadonlyArray<number>) =>
  Array.map(sizes, (size, index) => Array.makeBy(size, (row) => [`${index + 1}.${row + 1}`]));

const packed = (
  most: { readonly documents: number | null; readonly rows: number | null },
  ...sizes: ReadonlyArray<number>
) => Array.map(BookFiles.packed(rows(...sizes), { most }), (file) => Array.flatMap(file, Array.flatten));

describe("Documents in files", () => {
  it("are as many as a program takes at once, and never torn apart", () => {
    const none = { documents: null, rows: null };
    assert.deepStrictEqual(packed(none), []);
    assert.deepStrictEqual(packed(none, 1, 2), [["1.1", "2.1", "2.2"]]);
    assert.deepStrictEqual(packed({ ...none, documents: 2 }, 1, 1, 1), [["1.1", "2.1"], ["3.1"]]);
    assert.deepStrictEqual(packed({ ...none, rows: 3 }, 2, 1, 2, 2), [
      ["1.1", "1.2", "2.1"],
      ["3.1", "3.2"],
      ["4.1", "4.2"],
    ]);
  });
});
