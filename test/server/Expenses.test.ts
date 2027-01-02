/** What the operator itself pays, in the list, in the books and in the income report. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, HashMap, Redacted, Ref, Schema, Stream, String, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { ExpenseInput } from "#domain/Expenses";
import type { ExpenseId } from "#domain/Ids";
import type { Settings as Rules } from "#domain/Settings";
import { spanOfMonth } from "#domain/Spans";
import { CurrencyCode } from "#domain/Text";
import * as Attachments from "#server/Attachments";
import * as BooksByMonth from "#server/BooksByMonth";
import * as Currencies from "#server/Currencies";
import { Database } from "#server/database/Database";
import * as Datev from "#server/Datev";
import * as Expenses from "#server/Expenses";
import * as Headlines from "#server/Headlines";
import * as Invoices from "#server/Invoices";
import * as Journal from "#server/Journal";
import * as Modules from "#server/Modules";
import type { Received } from "#server/modules/Inbox";
import { inquiry, officeWording, operation } from "#server/Operation";
import * as Receiving from "#server/Receiving";
import * as Reports from "#server/Reports";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const accounts: NonNullable<(typeof Rules.Encoded)["bookAccounts"]> = {
  receivable: "1400",
  credit: "1718",
  revenue: [{ rate: 19_000, account: "8400" }],
  untaxed: "8200",
  reverseCharge: "8338",
  tax: "1776",
  money: { stripe: "1360" },
  elsewhere: "1200",
  noted: "1590",
  fees: "4970",
  grants: "8700",
  commission: "4760",
  commissionAbroad: "3123",
  expenses: "4900",
  inputTax: "1576",
};

const rent: typeof ExpenseInput.Encoded = {
  paidOn: "2025-01-10",
  supplier: "Rack & Power Ltd",
  description: "Servers in January",
  reference: "RE-1",
  currency: "USD",
  amount: 119_00,
  tax: 19_00,
  account: "4806",
  gateway: { other: "Bank" },
  note: "",
  supplierInvoiceId: null,
};

const january = "2025-01";
const euro = CurrencyCode.make("EUR");

const inputOf = (values: Partial<typeof ExpenseInput.Encoded>) =>
  Effect.orDie(Schema.decodeEffect(ExpenseInput)({ ...rent, ...values }));

/** A member of staff enters an expense. */
const enter = Effect.fnUntraced(function* (
  values: Partial<typeof ExpenseInput.Encoded> = {},
  files: ReadonlyArray<ReturnType<typeof Desk.upload>> = [],
) {
  const input = yield* inputOf(values);
  return yield* Attachments.withFiles(files, (kept) => Expenses.add(input, kept), "suppliers", "downloads");
});

const change = (id: ExpenseId, values: Partial<typeof ExpenseInput.Encoded>) =>
  Effect.flatMap(inputOf(values), (input) => operation(Expenses.edit(id, input)));

const listed = (filter: Parameters<typeof Expenses.list>[0] = {}) =>
  Effect.map(inquiry(Expenses.list(filter)), ({ entries }) => Array.map(entries, Struct.get("description")));

/** What the journal says of January. */
const postings = inquiry(
  Effect.flatMap(officeWording, (wording) => Journal.postingsIn(spanOfMonth(january), false, wording)),
).pipe(Effect.map(Array.map(({ amount, credit, debit, text }) => [text, debit, credit, amount])));

layer(World.layer, { buildPerTest: true })("Expenses", (test) => {
  test.effect("are kept with their files, found by what is said of them, and in the log", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const as = Desk.asAdmin(ada);
      const first = yield* enter({}, [Desk.upload("bill.pdf", "the bill")]).pipe(as);
      const licence = { supplier: "Panel Inc", description: "Licences", reference: "", paidOn: "2024-12-31" };
      const second = yield* enter({ ...licence, tax: 0 }).pipe(as);

      assert.deepStrictEqual(yield* listed(), ["Servers in January", "Licences"]);
      assert.deepStrictEqual(yield* listed({ search: "panel" }), ["Licences"]);
      assert.deepStrictEqual(yield* listed({ order: { by: "supplier", isDescending: false } }), [
        "Licences",
        "Servers in January",
      ]);

      const view = yield* inquiry(Expenses.view(first));
      World.isWith(view, {
        amount: World.dollars(119_00),
        tax: World.dollars(19_00),
        gateway: "Bank",
        isHanded: false,
        supplierInvoice: null,
      });
      const [bill] = view.files;
      assert(bill !== undefined);
      const { content } = yield* inquiry(Expenses.download(bill.id));
      assert.strictEqual(yield* Stream.mkString(Stream.decodeText(content)), "the bill");

      yield* change(second, { ...licence, tax: 0, amount: 20_00 }).pipe(as);
      yield* operation(Expenses.removeFile(bill.id)).pipe(as);
      yield* operation(Expenses.remove(first)).pipe(as);
      assert.deepStrictEqual(yield* listed(), ["Licences"]);
      const { read } = yield* Database;
      const log = yield* read.query.activities.findMany({ orderBy: { id: "asc" } });
      assert.deepStrictEqual(
        Array.filter(
          Array.map(log, ({ activity }) => activity._tag),
          String.startsWith("Expense"),
        ),
        ["ExpenseAdded", "ExpenseAdded", "ExpenseEdited", "ExpenseFileRemoved", "ExpenseDeleted"],
      );
    }),
  );

  test.effect("are paid by now, in a currency that is on offer, and in a way that there is", () =>
    Effect.gen(function* () {
      World.isWith(yield* Effect.flip(enter({ paidOn: "2025-01-16" })), { rule: "payment_in_future" });
      World.isWith(yield* Effect.flip(enter({ currency: "CHF" })), { rule: "currency_not_offered" });
      World.isWith(yield* Effect.flip(enter({ gateway: "nowhere" })), { rule: "gateway_unknown" });
    }),
  );

  test.effect("are in the journal on their account, with their tax on that of input tax", () =>
    Effect.gen(function* () {
      yield* World.setRules({ bookAccounts: accounts });
      yield* enter();
      // Fees that the provider has taken of what it holds, and that have no account of their own.
      yield* enter({
        supplier: "Stripe",
        description: "Fees",
        gateway: "stripe",
        account: null,
        amount: 10_00,
        tax: 0,
      });
      yield* enter({ description: "Credit for an outage", amount: -11_90, tax: -1_90 });
      assert.deepStrictEqual(yield* postings, [
        ["Rack & Power Ltd: Servers in January", "4806", "1200", 100_00],
        ["Rack & Power Ltd: Servers in January", "1576", "1200", 19_00],
        ["Stripe: Fees", "4900", "1360", 10_00],
        ["Rack & Power Ltd: Credit for an outage", "1200", "4806", 10_00],
        ["Rack & Power Ltd: Credit for an outage", "1200", "1576", 1_90],
      ]);

      const month = yield* inquiry(BooksByMonth.view(january));
      World.isWith(month, { entries: 3, open: 3 });
      assert.deepStrictEqual(month.money, [
        {
          received: World.dollars(0),
          refunded: World.dollars(0),
          fees: World.dollars(0),
          spent: World.dollars(117_10),
        },
      ]);
    }),
  );

  test.effect("stay as they are once an accountant has them, though their bill may still come", () =>
    Effect.gen(function* () {
      yield* World.setRules({ bookAccounts: accounts });
      const ada = yield* Desk.addAdmin("Ada");
      const as = Desk.asAdmin(ada);
      const id = yield* enter().pipe(as);
      yield* World.setDay("2025-02-03");
      yield* operation(BooksByMonth.handOver(january)).pipe(as);

      const { entries } = yield* inquiry(BooksByMonth.entries(january, {}, { language: "en", timeZone: null }));
      World.isWith(entries[0], {
        document: "RE-1",
        about: { _tag: "Expense", id },
        customer: null,
        isHanded: true,
      });
      World.isWith(yield* inquiry(Expenses.view(id)), { isHanded: true });
      World.isWith(yield* Effect.flip(change(id, { amount: 200_00 })), { rule: "expense_handed_over" });
      World.isWith(yield* Effect.flip(operation(Expenses.remove(id))), { rule: "expense_handed_over" });

      yield* Attachments.withFiles(
        [Desk.upload("bill.pdf", "late")],
        (kept) => Expenses.addFiles(id, kept),
        "suppliers",
        "downloads",
      ).pipe(as);
      const [bill] = (yield* inquiry(Expenses.view(id))).files;
      assert(bill !== undefined);
      World.isWith(yield* Effect.flip(operation(Expenses.removeFile(bill.id))), { rule: "expense_handed_over" });
    }),
  );

  test.effect("go to DATEV like everything else, unless they were paid in another currency than euros", () =>
    Effect.gen(function* () {
      const datev = { consultant: 29_098, client: 55_003, yearBegins: 1 };
      yield* World.setRules({ bookAccounts: accounts, datev });
      yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 0.9 }));
      yield* enter({ description: "In euros", currency: euro });
      yield* enter({ description: "In dollars" });
      const { batch } = yield* inquiry(Datev.view(spanOfMonth(january)));
      assert.deepStrictEqual(Array.map(batch?.omitted ?? [], Struct.pick(["kind", "reason", "amount"])), [
        { kind: "Spent", reason: "currency", amount: World.dollars(119_00) },
      ]);
    }),
  );

  test.effect("pay the e-invoice of a supplier once, and have its files", () =>
    Effect.gen(function* () {
      yield* Modules.save("accessPoint", {
        name: "einvoicebe",
        enabled: true,
        settings: { apiKey: Redacted.make("api-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d") },
      });
      const arrivedAt = yield* DateTime.now;
      const received: Received = {
        kind: "invoice",
        number: "RE-1",
        supplier: { name: "Rack & Power Ltd", taxId: null },
        issuedOn: CalendarDate.make("2025-01-02"),
        dueOn: null,
        total: World.dollars(119_00),
        arrivedAt,
        files: [{ name: "doc-1.xml", content: Stream.make(new TextEncoder().encode("<Invoice/>")) }],
      };
      yield* World.Outside.use(({ suppliers }) => Ref.update(suppliers, HashMap.set("doc-1", received)));
      yield* Receiving.orderDue;
      yield* World.work;
      const [invoice] = (yield* inquiry(Receiving.list({}))).entries;
      assert(invoice !== undefined);
      assert.isNull(invoice.expenseId);

      const id = yield* enter({ supplierInvoiceId: invoice.id });
      World.isWith((yield* inquiry(Receiving.list({}))).entries[0], { expenseId: id });
      World.isWith((yield* inquiry(Expenses.list({}))).entries[0], { files: 1 });
      const { supplierInvoice } = yield* inquiry(Expenses.view(id));
      assert.deepStrictEqual(Array.map(supplierInvoice?.files ?? [], Struct.get("name")), ["doc-1.xml"]);
      // It is changed without being in its own way.
      yield* change(id, { supplierInvoiceId: invoice.id, note: "Paid late" });
      World.isWith(yield* Effect.flip(enter({ supplierInvoiceId: invoice.id })), { rule: "supplier_invoice_entered" });
    }),
  );

  test.effect("are taken off the income, but not off that of a part of the customers", () =>
    Effect.gen(function* () {
      const { id: groupId } = yield* World.addGroup("Agencies", {});
      const { id } = yield* World.addCustomer("Ada", { groupId });
      const invoice = yield* World.onAccount(
        id,
        Invoices.raise({
          lines: [
            { kind: "manual", description: "Work", amount: Amount.make(10_00), taxable: false, taxClassId: null },
          ],
          due: World.begin,
        }),
      );
      yield* World.pay(invoice, "pi_1");
      yield* enter({ amount: 1_00, tax: 0 });
      yield* enter({ amount: 2_00, tax: 0, paidOn: "2024-12-31" });
      const rowOf = (filter: Parameters<typeof Reports.view>[1]) =>
        Effect.map(inquiry(Reports.view("income", { ...spanOfMonth(january), ...filter })), ({ rows }) =>
          Array.map(rows, (row) =>
            Array.map(Array.takeRight(row, 3), (cell): number | null =>
              cell._tag === "Money" ? cell.value.amount : null,
            ),
          ),
        );
      assert.deepStrictEqual(yield* rowOf({}), [[10_00, 1_00, 9_00]]);
      assert.deepStrictEqual(yield* rowOf({ group: groupId }), [[10_00, null, null]]);

      // A currency of which nothing was received has a row of its own, and is a part of the whole.
      yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 0.5 }));
      yield* enter({ currency: euro, amount: 2_00, tax: 0 });
      assert.deepStrictEqual(yield* rowOf({}), [
        [0, 2_00, -2_00],
        [10_00, 1_00, 9_00],
      ]);
      const headlines = yield* inquiry(Headlines.of("income", spanOfMonth(january)));
      assert.deepStrictEqual(
        Array.map(Array.takeRight(headlines, 3), ({ name, value }) => [name, value]),
        [
          ["net", { _tag: "Money" as const, value: World.dollars(10_00) }],
          ["expenses", { _tag: "Money" as const, value: World.dollars(5_00) }],
          ["afterExpenses", { _tag: "Money" as const, value: World.dollars(5_00) }],
        ],
      );
    }),
  );
});
