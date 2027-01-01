/** What wsctl would have invoiced beside what another system has: what both agree on, and where they differ. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Schema } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import { ComparedDays, type ComparedInvoice } from "#domain/ImportComparison";
import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Imports from "#server/Imports";

import { bytes, plan, type Records, run, written } from "../../support/imports.ts";
import * as World from "../../support/world.ts";

const days = { from: CalendarDate.make("2025-01-15"), until: CalendarDate.make("2025-01-31") };

const hosting = {
  customer: "7",
  name: "Hosting",
  status: "active",
  cycle: "monthly",
  registeredOn: "2024-02-01",
};

/** All that the other system had on the first day. */
const first: Records = {
  customers: [
    { id: "7", email: "grace@navy.example", name: "Grace Hopper" },
    { id: "9", email: "ken@bell.example", name: "Ken", company: "Bell" },
  ],
  services: [
    { ...hosting, id: "100", recurringAmount: "10.00", paidUntil: "2025-02-01" },
    { ...hosting, id: "101", parent: "100", recurringAmount: "2.00", paidUntil: "2025-02-01" },
    { ...hosting, id: "200", recurringAmount: "5.00", paidUntil: "2025-02-10" },
    { ...hosting, id: "300", customer: "9", cycle: "annually", recurringAmount: "120.00", paidUntil: "2025-02-05" },
  ],
  invoices: [{ id: "1", customer: "7", number: "A-1", status: "paid", issuedOn: "2025-01-02", total: "12.00" }],
  lines: [{ invoice: "1", description: "Hosting", amount: "12.00" }],
  payments: [{ id: "1", customer: "7", invoice: "1", amount: "12.00", paidOn: "2025-01-03" }],
};

const unpaid = { customer: "7", status: "unpaid", dueOn: "2025-02-01" };

const compare = (later: Records, records = first) =>
  Imports.compare(written(records), written(later), { plan: plan(), days });

const brief = (invoice: ComparedInvoice | null) =>
  invoice === null ? null : [invoice.issuedOn, invoice.total, Array.map(invoice.lines, ({ amount }) => amount)];

const countOf = (table: typeof tables.activities | typeof tables.customers | typeof tables.invoices) =>
  Database.use(({ read }) => read.$count(table));

const isTaken = (from: string, until: string) => Option.isSome(Schema.decodeOption(ComparedDays)({ from, until }));

layer(World.layer, { buildPerTest: true })("A comparison of two systems", (it) => {
  it.effect("counts what both invoice, and tells what only one of them does, or with another amount", () =>
    Effect.gen(function* () {
      const before = yield* Effect.all([
        countOf(tables.customers),
        countOf(tables.invoices),
        countOf(tables.activities),
      ]);
      const found = yield* compare({
        invoices: [
          ...(first.invoices ?? []),
          // The same as here, two days later.
          { ...unpaid, id: "2", number: "A-2", issuedOn: "2025-01-20", total: "12.00" },
          { ...unpaid, id: "3", number: "A-3", issuedOn: "2025-01-27", total: "5.50" },
          // By hand, for something that wsctl knows nothing of.
          { ...unpaid, id: "4", number: "A-4", issuedOn: "2025-01-21", total: "30.00" },
          // For a service that was ordered since, and of a customer who came since.
          { ...unpaid, id: "5", number: "A-5", issuedOn: "2025-01-22", total: "7.00" },
          { ...unpaid, id: "6", number: "A-6", customer: "11", issuedOn: "2025-01-23", total: "9.00" },
          // After the last day.
          { ...unpaid, id: "8", number: "A-8", issuedOn: "2025-02-01", total: "99.00" },
        ],
        lines: [
          { invoice: "2", description: "Hosting", amount: "10.00", service: "100" },
          { invoice: "2", description: "Space", amount: "2.00", service: "101" },
          { invoice: "3", description: "Hosting", amount: "5.50", service: "200" },
          { invoice: "4", description: "Advice", amount: "30.00" },
          { invoice: "5", description: "Hosting", amount: "7.00", service: "400" },
          { invoice: "6", description: "Hosting", amount: "9.00", service: "500" },
          { invoice: "8", description: "Hosting", amount: "99.00", service: "100" },
        ],
      });
      assert.deepStrictEqual([found.faults, found.laterFaults, found.refused], [[], [], 0]);
      assert.deepStrictEqual([found.equal, found.shifts, found.others], [1, [{ days: -2, count: 1 }], 2]);
      assert.deepStrictEqual(
        Array.map(found.differences, ({ customer, here, there }) => [customer.name, brief(there), brief(here)]),
        [
          ["Grace Hopper", ["2025-01-21", 3000, [3000]], null],
          ["Bell", null, ["2025-01-22", 12_000, [12_000]]],
          ["Grace Hopper", ["2025-01-27", 550, [550]], ["2025-01-27", 500, [500]]],
        ],
      );
      assert.deepStrictEqual(
        Array.map(found.sums, ({ here, there }) => [there.amount, here.amount]),
        [[4750, 13_700]],
      );
      // Nothing of it stays.
      assert.deepStrictEqual(
        yield* Effect.all([countOf(tables.customers), countOf(tables.invoices), countOf(tables.activities)]),
        before,
      );
    }),
  );

  it.effect("tells an invoice with another tax, and one whose lines say nothing of what they are for", () =>
    Effect.gen(function* () {
      const found = yield* compare({
        invoices: [
          { ...unpaid, id: "2", number: "A-2", issuedOn: "2025-01-18", total: "12.00", tax1: "1.92" },
          { ...unpaid, id: "3", number: "A-3", issuedOn: "2025-01-27", total: "5.00" },
          { ...unpaid, id: "4", customer: "9", number: "A-4", issuedOn: "2025-01-22", total: "100.00" },
        ],
        lines: [
          { invoice: "2", description: "Hosting", amount: "10.08", service: "100" },
          { invoice: "3", description: "Hosting", amount: "5.00" },
          { invoice: "4", description: "Hosting", amount: "100.00" },
        ],
      });
      assert.deepStrictEqual([found.equal, found.shifts], [1, []]);
      const [taxed, other, ...more] = found.differences;
      World.isWith(taxed?.there ?? undefined, { total: 1200, tax: 192 });
      World.isWith(taxed?.here ?? undefined, { total: 1200, tax: 0 });
      World.isWith(other?.there ?? undefined, { total: 10_000, tax: 0 });
      World.isWith(other?.here ?? undefined, { total: 12_000, tax: 0 });
      assert.deepStrictEqual(more, []);
    }),
  );

  it.effect("counts what was rejected, and compares nothing if a file cannot be read", () =>
    Effect.gen(function* () {
      const later: Records = { invoices: [{ ...unpaid, id: "2", issuedOn: "2025-01-18", total: "12.00" }] };
      const lacking = yield* compare(later, {
        ...first,
        services: Array.map(first.services ?? [], (service) => ({ ...service, customer: "7", product: "Unknown" })),
      });
      assert.deepStrictEqual([lacking.refused, lacking.equal, lacking.differences.length], [4, 0, 1]);
      const unreadable = yield* Imports.compare(
        written(first),
        { invoices: bytes('"id","customer"\r\n"2","7"') },
        { plan: plan(), days },
      );
      assert.deepStrictEqual(
        [unreadable.faults.length, unreadable.laterFaults.length > 0, unreadable.differences],
        [0, true, []],
      );
    }),
  );

  it.effect("leaves out the customers who are here since an import", () =>
    Effect.gen(function* () {
      yield* run(first);
      const found = yield* compare({
        invoices: [{ ...unpaid, id: "2", issuedOn: "2025-01-18", total: "12.00" }],
        lines: [{ invoice: "2", description: "Hosting", amount: "12.00", service: "100" }],
      });
      assert.deepStrictEqual([found.equal, found.others, found.differences, found.sums], [0, 1, [], []]);
    }),
  );

  it("takes an end after the beginning, and at most a year", () => {
    assert.deepStrictEqual(
      [
        isTaken("2025-01-15", "2025-01-15"),
        isTaken("2025-01-15", "2025-01-16"),
        isTaken("2025-01-15", "2026-01-16"),
        isTaken("2025-01-15", "2026-01-17"),
      ],
      [false, true, true, false],
    );
  });
});
