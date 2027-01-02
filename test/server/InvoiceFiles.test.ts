/** Many invoices as one file, and the link by which somebody gets those of each month. */
import { assert, describe, it, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Exit, flow, Option, Redacted, Schema, Stream, String, Struct } from "effect";
import { Zip } from "effect/encoding";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { type InvoiceSelection, type InvoicesInFile, MonthlyInvoices } from "#domain/Documents";
import { receivesAsUsual } from "#domain/Electronic";
import type { AdminId, CustomerId, InvoiceId } from "#domain/Ids";
import { LeitwegId } from "#domain/LeitwegId";
import type { Permission } from "#domain/Permission";
import { CountryCode } from "#domain/Text";
import * as Billing from "#server/Billing";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Dispatches from "#server/Dispatches";
import * as InvoiceFiles from "#server/documents/InvoiceFiles";
import * as Invoices from "#server/Invoices";
import { inquiry, operation } from "#server/Operation";
import * as SharedInvoices from "#server/SharedInvoices";

import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const line = (amount: number) => ({
  kind: "manual" as const,
  description: "Work",
  amount: Amount.Amount.make(amount),
  taxable: false,
  taxClassId: null,
});

const raise = (customerId: CustomerId, amount = 100) =>
  World.onAccount(customerId, Invoices.raise({ lines: [line(amount)], due: World.begin, owed: true }));

const file = (wanted: InvoicesInFile) =>
  inquiry(
    Effect.gen(function* () {
      const { content, name, type } = yield* InvoiceFiles.file(wanted, "staff", { language: "en", timeZone: null });
      return { name, type, bytes: yield* Stream.mkUint8Array(content) };
    }),
  );

/** The files in an archive, as whoever opens it finds them. */
const unpacked = (bytes: Uint8Array) =>
  Stream.make(bytes).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.mapEffect(({ body, header }) =>
      Effect.map(Stream.mkUint8Array(body), (content) => ({
        name: header.path,
        text: new TextDecoder().decode(content),
      })),
    ),
    Stream.runCollect,
    Effect.orDie,
  );

const numbersIn = ({ bytes }: { readonly bytes: Uint8Array }) =>
  Schema.decodeEffect(World.Printed)(new TextDecoder().decode(bytes)).pipe(
    Effect.orDie,
    Effect.map(({ sheets }) => Array.map(sheets, Struct.get("number"))),
  );

const rowsIn = ({ bytes }: { readonly bytes: Uint8Array }) => String.split("\r\n")(new TextDecoder().decode(bytes));

const change = (id: InvoiceId, values: Partial<typeof tables.invoices.$inferInsert>) =>
  operation(Writer.use((writer) => writer.update(tables.invoices).set(values).where(eq(tables.invoices.id, id))));

/** Takes back a part of an invoice. */
const credit = (id: InvoiceId, amount: number) =>
  Effect.gen(function* () {
    const { lines } = yield* inquiry(Billing.staffView(id));
    yield* operation(
      Billing.withOwnerOf(id)(
        Billing.credit(id, {
          lines: Array.map(lines, (item) => ({ id: item.id, amount: Amount.Positive.make(amount) })),
          reason: "Not delivered",
          time: null,
          notify: false,
        }),
      ),
    );
  });

describe("Names of files", () => {
  it("are given once, also where one is as another one with a number would be", () => {
    assert.deepStrictEqual(InvoiceFiles.distinctNames(["a.pdf", "A.pdf", "a-2.pdf", "a-2-2.pdf", "a.pdf", "b.pdf"]), [
      "a.pdf",
      "A-2.pdf",
      "a-2-2.pdf",
      "a-2-2-2.pdf",
      "a-3.pdf",
      "b.pdf",
    ]);
  });
});

layer(World.layer, { buildPerTest: true })("A file of invoices", (test) => {
  test.effect("has those that are wanted by their days, and no draft and no pro forma invoice", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Ada");
      const { id: other } = yield* World.addCustomer("Ben");
      const [first, second, third] = [yield* raise(id), yield* raise(id), yield* raise(other)];
      yield* change(second.id, { gateway: "banktransfer" });
      yield* World.onAccount(id, World.draft({ lines: [line(1)], due: World.begin, notes: "" }));

      const all = yield* file({});
      assert.strictEqual(all.name, `Invoices-${first.number}-${third.number}.pdf`);
      assert.deepStrictEqual(yield* numbersIn(all), [first.number, second.number, third.number]);
      assert.deepStrictEqual(yield* numbersIn(yield* file({ gateway: "banktransfer" })), [second.number]);
      assert.deepStrictEqual(yield* numbersIn(yield* file({ customerId: other })), [third.number]);
      assert.deepStrictEqual(yield* numbersIn(yield* file({ invoices: [third.id] })), [third.number]);
      const late = CalendarDate.make("2025-02-01");
      World.isWith(yield* Effect.flip(file({ from: late })), { _tag: "NotFound" });

      World.isWith(yield* inquiry(InvoiceFiles.figures({ status: "unpaid", from: World.begin })), {
        documents: 3,
        electronic: 0,
      });
      World.isWith(yield* inquiry(InvoiceFiles.figures({ status: "paid" })), { documents: 0 });
    }),
  );

  test.effect("leaves out a pro forma invoice, which is issued again once it is paid, unless it was chosen", () =>
    Effect.gen(function* () {
      yield* World.setRules({ proformaNumbers: { format: "PF-{NUMBER}", restarts: "never" } });
      const { id } = yield* World.addCustomer("Ada");
      const issued = yield* raise(id);
      World.isWith(yield* Effect.flip(file({})), { _tag: "NotFound" });
      assert.deepStrictEqual(yield* numbersIn(yield* file({ invoices: [issued.id] })), [issued.number]);
    }),
  );

  test.effect("can be an archive with a file for each, and with what corrects them", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Ada");
      const [first, second] = [yield* raise(id), yield* raise(id)];
      yield* credit(first.id, 40);
      const plain = yield* file({ format: "pdfs" });
      World.isWith(plain, { name: `Invoices-${first.number}-${second.number}.zip`, type: "application/zip" });
      assert.deepStrictEqual(Array.map(yield* unpacked(plain.bytes), Struct.get("name")), [
        `Invoice-${first.number}.pdf`,
        `Invoice-${second.number}.pdf`,
      ]);
      const files = yield* unpacked((yield* file({ format: "pdfs", corrections: "yes" })).bytes);
      assert.deepStrictEqual(Array.map(files, Struct.get("name")), [
        `Invoice-${first.number}.pdf`,
        `Invoice-${second.number}.pdf`,
        "Credit-note-CN-1.pdf",
      ]);
      assert.include(files[2]?.text, "CN-1");
      World.isWith(yield* inquiry(InvoiceFiles.figures({ corrections: "yes" })), { documents: 3 });
    }),
  );

  test.effect("gives each file a name of its own, whatever the operator calls them", () =>
    Effect.gen(function* () {
      const numbers = { format: "R{NUMBER}", restarts: "never" } as const;
      yield* World.setRules({ documentFileName: "{{number}}", invoiceNumbers: numbers, creditNoteNumbers: numbers });
      const { id } = yield* World.addCustomer("Ada");
      const { id: first } = yield* raise(id);
      yield* credit(first, 40);
      const { bytes } = yield* file({ format: "pdfs", corrections: "yes" });
      assert.deepStrictEqual(Array.map(yield* unpacked(bytes), Struct.get("name")), ["R1.pdf", "R1-2.pdf"]);
    }),
  );

  test.effect("can have the e-invoices alone, of those that have one", () =>
    Effect.gen(function* () {
      yield* World.setRules({
        companyName: "Beispiel GmbH",
        companyAddress: {
          country: "DE",
          area: "",
          locality: "Berlin",
          district: "",
          postcode: "10115",
          sortingCode: "",
          lines: ["Weg 1"],
        },
        companyTaxId: "DE123456789",
        companyEmail: "rechnung@beispiel.example",
        invoiceContact: "Buchhaltung",
        companyPhone: "+49301234567",
        bankAccount: "DE02120300000000202051",
        bankCode: "BYLADEM1001",
        untaxedCategory: "E",
        untaxedReason: { de: "Steuerfrei nach § 4 Nr. 8 UStG" },
      });
      const address = {
        country: CountryCode.make("DE"),
        area: "",
        locality: "Musterhausen",
        district: "",
        postcode: "12345",
        sortingCode: "",
        lines: ["Rathausplatz 1"],
      };
      const { id: plain } = yield* World.addCustomer("Ada");
      yield* raise(plain);
      World.isWith(yield* Effect.flip(file({ customerId: plain, format: "electronic" })), { _tag: "NotFound" });
      const { id: buyer } = yield* World.addCustomer("Erika", {
        address,
        receiving: { ...receivesAsUsual, format: "xrechnung", leitwegId: LeitwegId.make("04011000-1234512345-06") },
      });
      const { number } = yield* raise(buyer);
      const { id: other } = yield* World.addCustomer("Max", {
        address,
        receiving: { ...receivesAsUsual, format: "facturx" },
      });
      const carried = yield* raise(other);

      const files = yield* unpacked((yield* file({ format: "electronic" })).bytes);
      assert.deepStrictEqual(Array.map(files, Struct.get("name")), [
        `Invoice-${number}.xml`,
        `Invoice-${carried.number}.pdf`,
      ]);
      assert.include(files[0]?.text, `<cbc:ID>${number}</cbc:ID>`);
      World.isWith(yield* inquiry(InvoiceFiles.figures({})), { documents: 3, electronic: 2 });
    }),
  );

  test.effect("can be a table, in which credit notes are negative and all of it adds up", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Ada");
      const [first, second] = [yield* raise(id, 1000), yield* raise(id, 500)];
      yield* credit(first.id, 400);
      const written = yield* file({ format: "csv", corrections: "yes" });
      assert.strictEqual(written.name, `Invoices-${first.number}-CN-1.csv`);
      const [head, ...rows] = Array.map(rowsIn(written), String.split(","));
      assert.strictEqual(head?.length, 12);
      assert.deepStrictEqual(
        Array.map(Array.dropRight(rows, 1), (row) => Array.map([0, 2, 11], (column) => row[column] ?? null)),
        [
          [first.number, "", "10.00"],
          [second.number, "", "5.00"],
          ["CN-1", first.number, "-4.00"],
        ],
      );
      assert.lengthOf(rowsIn(yield* file({ format: "csv" })), 4);
    }),
  );

  test.effect("is about as large as was said before", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Ada");
      yield* Effect.forEach(Array.range(1, 12), () => raise(id));
      const { bytes } = yield* inquiry(InvoiceFiles.figures({}));
      yield* Effect.forEach(["pdf", "pdfs", "csv"] as const, (format) =>
        Effect.map(file({ format }), (made) => {
          assert.closeTo(bytes[format] / made.bytes.length, 1, 0.1, format);
        }),
      );
    }),
  );
});

const selection: InvoiceSelection = {
  customerId: null,
  gateway: null,
  status: null,
  corrections: false,
  format: "pdf",
};

const setMonthly = (admin: AdminId, monthly: typeof MonthlyInvoices.Encoded | null) =>
  Effect.flatMap(
    Schema.decodeEffect(Schema.NullOr(MonthlyInvoices))(monthly),
    flow(Dispatches.setMonthly, operation),
  ).pipe(Desk.asAdmin(admin));

const adviser = "adviser@example.com";
const toAdviser = { invoices: selection, recipients: [adviser] };

/** The mails that go out on a day. */
const sentOn = (day: string) =>
  Effect.gen(function* () {
    yield* World.setDay(day);
    yield* Post.clear;
    yield* Dispatches.order;
    yield* World.work;
    return yield* Post.letters;
  });

/** What the link of a mail has at its end. */
const tokenIn = (text: string) =>
  Option.map(Option.fromNullishOr(/\/invoice-files\/([^\s"]+)/.exec(text)?.[1]), Redacted.make).pipe(Option.getOrThrow);

const look = (token: Redacted.Redacted) => inquiry(SharedInvoices.look(token));

/** Narrows down what an administrator may do. */
const allow = (id: AdminId, permissions: ReadonlyArray<Permission>) =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const role = writer.select({ id: tables.admins.roleId }).from(tables.admins).where(eq(tables.admins.id, id));
      yield* writer.update(tables.roles).set({ permissions }).where(eq(tables.roles.id, role));
    }),
  );

layer(Post.layer, { buildPerTest: true })("The invoices of each month", (test) => {
  test.effect("go to somebody outside as a link to those of the month before, and to nothing else", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const { id } = yield* World.addCustomer("Lena");
      const january = yield* raise(id);
      assert.isNull(yield* inquiry(Dispatches.monthly));
      yield* setMonthly(ada, toAdviser);
      assert.deepStrictEqual(yield* inquiry(Dispatches.monthly), toAdviser);
      yield* World.setDay("2025-02-01");
      yield* raise(id);

      const [letter, ...others] = yield* sentOn("2025-02-01");
      assert.deepStrictEqual(others, []);
      assert.include(letter?.text, "Invoices");
      assert.include(letter?.text, "Entries: 1");
      assert.notInclude(letter?.text, "/admin/");
      const token = tokenIn(letter?.text ?? "");
      World.isWith(yield* look(token), {
        _tag: "Open",
        from: "2025-01-01",
        until: "2025-01-31",
        format: "pdf",
        documents: 1,
        goodUntil: "2025-04-02",
      });
      const { content } = yield* inquiry(SharedInvoices.file(token));
      assert.deepStrictEqual(yield* numbersIn({ bytes: yield* Stream.mkUint8Array(content) }), [january.number]);

      const { read } = yield* Database;
      const logged = yield* read.query.emailLogs.findMany();
      assert.isTrue(
        Array.every(logged, ({ body }) => !String.includes(Redacted.value(token))(body)),
        "the log is for more people",
      );
      assert.deepStrictEqual(yield* look(Redacted.make("another")), { _tag: "Over" });

      yield* World.setDay("2025-04-03");
      assert.deepStrictEqual(yield* look(token), { _tag: "Over" });
      World.isWith(yield* Effect.flip(inquiry(SharedInvoices.file(token))), { _tag: "NotFound" });
    }),
  );

  test.effect("have links that are over once the reader does not get them any more, or whoever said so may not", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const ben = yield* Desk.addAdmin("Ben");
      const { id } = yield* World.addCustomer("Lena");
      yield* raise(id);
      yield* setMonthly(ben, toAdviser);
      const token = tokenIn((yield* sentOn("2025-02-01"))[0]?.text ?? "");
      yield* allow(ben, ["settings.change"]);
      World.isWith(yield* look(token), { _tag: "Over" });
      yield* setMonthly(ada, { invoices: selection, recipients: [adviser, "office@example.com"] });
      World.isWith(yield* look(token), { _tag: "Open" });
      yield* setMonthly(ada, { invoices: selection, recipients: ["office@example.com"] });
      World.isWith(yield* look(token), { _tag: "Over" });
    }),
  );

  test.effect("lead whoever works here to the pages for staff, and end when nobody is to get them", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const { id } = yield* World.addCustomer("Lena");
      yield* raise(id);
      yield* setMonthly(ada, { invoices: selection, recipients: ["ada@staff.example"] });
      const [letter] = yield* sentOn("2025-02-01");
      assert.include(letter?.text, "/admin/invoices?");
      assert.notInclude(letter?.text, "/invoice-files/");
      yield* setMonthly(ada, null);
      assert.isNull(yield* inquiry(Dispatches.monthly));
      assert.deepStrictEqual(yield* sentOn("2025-03-01"), []);
    }),
  );

  test.effect("are not for those of the staff who may not see invoices", () =>
    Effect.gen(function* () {
      const ben = yield* Desk.addAdmin("Ben");
      yield* Desk.addAdmin("Ada");
      yield* allow(ben, ["settings.change"]);
      assert.isTrue(Exit.isFailure(yield* Effect.exit(setMonthly(ben, toAdviser))));
    }),
  );
});
