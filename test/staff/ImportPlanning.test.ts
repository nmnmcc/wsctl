/** The plan of an import in its form: it stays what it says, and has a place for what nobody knows. */
import { assert, describe, it } from "@effect/vitest";
import { Result, Schema } from "effect";

import { ImportPlan } from "#domain/Imports";
import { freeFor, kindNamed, PlanInput, type PlanValues, withUnknown } from "#staff/pages/setup/ImportPlanning";

// oxlint-disable-next-line effecttsgo/schema-sync -- What tests write here is a plan.
const planOf = Schema.decodeSync(ImportPlan);

const plan = planOf({
  source: "old-system",
  days: "dmy",
  decimal: ",",
  timeZone: "Europe/Berlin",
  columns: { customers: { taxId: "VAT number" } },
  values: { services: { product: { "Basic 5 GB": "Starter", constructor: "Business" } } },
  same: ["1042"],
  addresses: [{ from: "/viewinvoice.php?id={id}", to: { _tag: "Record", kind: "invoices" } }],
  readOn: "2025-01-15",
});

const held: PlanValues = {
  source: "old-system",
  days: "dmy",
  decimal: ",",
  timeZone: "Europe/Berlin",
  columns: [{ file: "customers", there: "VAT number", here: "taxId" }],
  values: [
    { file: "services", column: "product", there: "Basic 5 GB", here: "Starter" },
    { file: "services", column: "product", there: "constructor", here: "Business" },
  ],
  same: ["1042"],
  addresses: [{ from: "/viewinvoice.php?id={id}", to: { _tag: "Record", kind: "invoices" } }],
  readOn: "2025-01-15",
};

const named = (name: string) => kindNamed(name, []);

describe("The plan of an import", () => {
  it("knows the records in a file by its name, also by the one that other systems give it", () => {
    assert.strictEqual(named("customers.csv"), "customers");
    assert.strictEqual(named("Transactions.CSV"), "payments");
    assert.strictEqual(named("Ticket Replies.csv"), "messages");
    assert.strictEqual(named("constructor.csv"), null);
    // Whoever has two of them says which one is meant.
    assert.strictEqual(kindNamed("clients.csv", ["customers"]), null);
  });

  it("is in its form what it is in its file", () => {
    assert.deepStrictEqual(Schema.encodeResult(PlanInput)(plan), Result.succeed(held));
    assert.deepStrictEqual(Schema.decodeResult(PlanInput)(held), Result.succeed(plan));
  });

  it("has a place for what a trial has found, and says nothing of it until somebody does", () => {
    const next = withUnknown(held, {
      ignored: [
        { file: "customers", column: "Kind" },
        { file: "customers", column: "VAT number" },
      ],
      guessed: [{ file: "customers", column: "Date created", here: "registeredOn" }],
      unassigned: [
        { file: "services", column: "product", value: "Basic 5 GB" },
        { file: "services", column: "product", value: "Gold" },
        { file: "services", column: "cycle", value: "Now and then" },
      ],
    });
    assert.deepStrictEqual(next.columns, [
      ...held.columns,
      { file: "customers", there: "Date created", here: "registeredOn" },
      { file: "customers", there: "Kind", here: null },
    ]);
    assert.deepStrictEqual(next.values, [
      ...held.values,
      { file: "services", column: "product", there: "Gold", here: null },
      { file: "services", column: "cycle", there: "Now and then", here: null },
    ]);
    const { columns, unread, values } = Result.getOrThrow(Schema.decodeResult(PlanInput)(next));
    assert.deepStrictEqual(columns, { customers: { taxId: "VAT number", registeredOn: "Date created" } });
    assert.deepStrictEqual(unread, { customers: ["Kind"] });
    assert.deepStrictEqual(values, plan.values);
  });

  it("makes one name of its halves, and keeps what somebody does not want to be read", () => {
    const halves = planOf({
      source: "old-system",
      columns: { customers: { name: ["First name", "Last name"] } },
      unread: { customers: ["Balance"] },
    });
    const written = Result.getOrThrow(Schema.encodeResult(PlanInput)(halves));
    assert.deepStrictEqual(written.columns, [
      { file: "customers", there: "First name", here: "name" },
      { file: "customers", there: "Last name", here: "name" },
      { file: "customers", there: "Balance", here: null },
    ]);
    assert.deepStrictEqual(Schema.decodeResult(PlanInput)(written), Result.succeed(halves));
    // Another half can be added, though the name is taken already.
    assert.include(freeFor(written, { file: "customers", there: "Balance" }, ["name", "notes"]), "name");
  });

  it("gives a name to one column of a file only", () => {
    const all = ["taxId", "notes"];
    assert.deepStrictEqual(freeFor(held, { file: "customers", there: "Kind" }, all), ["notes"]);
    assert.deepStrictEqual(freeFor(held, { file: "customers", there: "VAT number" }, all), all);
    assert.deepStrictEqual(freeFor(held, { file: "contacts", there: "Kind" }, all), all);
  });
});
