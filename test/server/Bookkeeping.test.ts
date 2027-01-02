/** What the programs for accounting get of the documents of customers. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Ref, Struct } from "effect";

import { Amount, Positive, zero } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import { BookkeeperName, ModuleName } from "#domain/Modules";
import { CountryCode, CurrencyCode } from "#domain/Text";
import * as Billing from "#server/Billing";
import * as Bookkeeping from "#server/Bookkeeping";
import * as Connections from "#server/Connections";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Failures from "#server/Failures";
import * as Invoices from "#server/Invoices";
import * as Modules from "#server/Modules";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, operation } from "#server/Operation";
import * as OwnCredit from "#server/OwnCredit";
import * as Payments from "#server/Payments";

import { addAdmin, addClerk, asAdmin } from "../support/desk.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const euro = CurrencyCode.make("EUR");
const lexware = BookkeeperName.make("lexware");

const refusal = new ModuleError({ reason: "Refused", detail: "The number is taken." });

const inUse = Modules.save("bookkeeper", { name: "lexware", enabled: true, settings: { apiKey: "one" } });

const withEuros = operation(
  Writer.use((writer) => writer.insert(tables.currencies).values({ code: euro, decimals: 2, rate: 1 })),
);

/** A company in Austria that pays in euros, and taxes there for a company in Germany that sells. */
const buyer = Effect.gen(function* () {
  yield* withEuros;
  yield* World.setRules({ companyAddress: addressIn("DE"), taxes: true });
  yield* World.addTax("AT", 20_000);
  return yield* World.addCustomer("Grete Weiß", {
    currency: euro,
    company: "Weiß GmbH",
    address: addressIn("AT"),
  });
});

const invoice = (id: CustomerId, value = 100_00) =>
  World.onAccount(
    id,
    Invoices.raise({
      lines: [
        { kind: "manual", description: "Work", amount: Amount.make(value), taxable: true, taxClassId: null },
        { kind: "manual", description: "Stamps", amount: Amount.make(5_00), taxable: false, taxClassId: null },
      ],
      due: CalendarDate.make("2025-01-29"),
      owed: true,
    }),
  );

/** What the clock does every minute, with the jobs that it orders. */
const minute = Effect.andThen(Bookkeeping.orderNext, World.work);

const bills = World.Outside.use((outside) => Ref.get(outside.bills));
const numbers = Effect.map(
  bills,
  Array.map(({ bill }) => bill.number),
);
const calls = World.Outside.use((outside) => Ref.get(outside.calls));
const answers = (trouble: ModuleError | undefined) => World.Outside.use((outside) => Ref.set(outside.trouble, trouble));

const seen = Effect.map(
  inquiry(Connections.account("bookkeeper", ModuleName.make("lexware"))),
  ({ standing }) => standing?.submitted ?? null,
);
const earlier = (since: string) => operation(Bookkeeping.submitEarlier(lexware, { since: CalendarDate.make(since) }));

const creditNote = (id: InvoiceId, amount: number) =>
  Effect.gen(function* () {
    const { lines } = yield* inquiry(Billing.staffView(id));
    return yield* operation(
      Billing.withOwnerOf(id)(
        Billing.credit(id, {
          lines: Array.map(Array.take(lines, 1), (line) => ({ id: line.id, amount: Amount.make(amount) })),
          reason: "Not delivered",
          time: null,
          notify: false,
        }),
      ),
    );
  });

const debitNote = (id: InvoiceId, amount: number) =>
  operation(
    Billing.withOwnerOf(id)(
      Billing.debit(id, {
        lines: [{ description: "Travel", amount: Positive.make(amount), taxable: false, taxClassId: null }],
        reason: "",
        due: CalendarDate.make("2025-01-29"),
        notify: false,
      }),
    ),
  );

/** What it was told of payments: of which document, how much, and by what it knows that. */
const paid = World.Outside.use((outside) =>
  Effect.map(
    Ref.get(outside.paid),
    Array.map(({ bill, payment: { amount, document } }) => [document.kind, amount, bill === `bill-${document.number}`]),
  ),
);

layer(World.layer, { buildPerTest: true })("A program for accounting", (test) => {
  test.effect("gets each document once, with whoever pays and what is taxed", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* buyer;
      const raised = yield* invoice(id);
      const { number } = yield* World.invoiceNow(raised.id);
      yield* minute;
      yield* minute;
      assert.deepStrictEqual(yield* calls, ["customer Grete Weiß", `enter ${number}`]);
      const [entered] = yield* bills;
      assert(entered !== undefined);
      const { file, ...bill } = entered.bill;
      assert.deepStrictEqual(bill, {
        kind: "invoice",
        number: number ?? "",
        corrects: null,
        issuedOn: World.begin,
        dueOn: CalendarDate.make("2025-01-29"),
        currency: { code: euro, decimals: 2 },
        total: Amount.make(125_00),
        taxed: [{ percent: 20, amount: Amount.make(100_00), tax: Amount.make(20_00) }],
        secondTax: zero,
        untaxed: Amount.make(5_00),
        advance: zero,
        isReverseCharge: false,
        taxedIn: CountryCode.make("AT"),
        seller: CountryCode.make("DE"),
        buyer: CountryCode.make("AT"),
      });
      // The papers of the tests hold what is printed in place of a PDF.
      assert.include(new TextDecoder().decode(file.content), number ?? "");
      const known = yield* World.Outside.use(({ buyers }) => Ref.get(buyers));
      assert.deepStrictEqual(
        Array.map(Array.fromIterable(known), ([name, one]) => [name, one.id, one.company, one.where?.country]),
        [["buyer-1", id, "Weiß GmbH", CountryCode.make("AT")]],
      );
    }),
  );

  test.effect("gets what corrects an invoice, without signs, and knows whose it is", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* buyer;
      const raised = yield* invoice(id);
      yield* minute;
      yield* creditNote(raised.id, 50_00);
      yield* minute;
      const { number } = yield* World.invoiceNow(raised.id);
      const [, note] = yield* bills;
      assert.strictEqual(note?.buyer, "buyer-1");
      World.isWith(note?.bill, {
        kind: "credit_note",
        corrects: number,
        dueOn: null,
        total: 60_00,
        taxed: [{ percent: 20, amount: 50_00, tax: 10_00 }],
        secondTax: 0,
        untaxed: 0,
      });
    }),
  );

  test.effect("takes what is taxed at no rate as sold without taxes", () =>
    Effect.gen(function* () {
      yield* inUse;
      yield* withEuros;
      const { id } = yield* World.addCustomer("Ada", { currency: euro });
      yield* invoice(id);
      yield* minute;
      World.isWith((yield* bills)[0]?.bill, { total: 105_00, taxed: [], secondTax: 0, untaxed: 105_00, buyer: null });
    }),
  );

  test.effect("is not told of documents in currencies that it does not take, nor of credit that was bought", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* World.addCustomer();
      yield* invoice(id);
      const { id: inEuros } = yield* buyer;
      yield* World.onAccount(inEuros, OwnCredit.buy({ amount: Amount.make(50_00) }));
      yield* minute;
      assert.deepStrictEqual(yield* numbers, []);
    }),
  );

  test.effect("gets earlier documents only when staff ask for them, and never one twice", () =>
    Effect.gen(function* () {
      const { id } = yield* buyer;
      const first = yield* invoice(id);
      yield* World.setDay("2025-02-03");
      const second = yield* invoice(id);
      yield* inUse;
      yield* minute;
      assert.deepStrictEqual(yield* numbers, []);
      assert.strictEqual(yield* earlier("2025-02-01"), 1);
      assert.strictEqual(yield* earlier("2025-01-01"), 1);
      assert.strictEqual(yield* earlier("2025-01-01"), 0);
      yield* minute;
      const issued = yield* Effect.forEach([second, first], ({ id: one }) => World.invoiceNow(one));
      assert.deepStrictEqual(
        yield* numbers,
        Array.map(issued, ({ number }) => number ?? ""),
      );
      const other = Bookkeeping.submitEarlier(BookkeeperName.make("another"), { since: World.begin });
      World.isWith(yield* Effect.flip(operation(other)), { rule: "module_unavailable" });
    }),
  );

  test.effect("is asked again later if it does not answer, and staff see what it refused", () =>
    Effect.gen(function* () {
      yield* inUse;
      const admin = yield* addAdmin("Ada");
      const { id } = yield* buyer;
      const { id: invoiceId } = yield* invoice(id);
      yield* answers(World.unreachable);
      yield* minute;
      const waits = { waiting: 1, failed: 0, entered: 0, latest: [] };
      assert.deepStrictEqual(yield* seen.pipe(asAdmin(admin)), waits);

      yield* answers(refusal);
      yield* minute;
      World.isWith((yield* seen.pipe(asAdmin(admin))) ?? undefined, { waiting: 0, failed: 1, entered: 0 });
      const [failure, ...others] = yield* World.failures;
      assert.isEmpty(others);
      World.isWith(failure, { task: "submit", matter: { _tag: "Invoice", id: invoiceId } });

      yield* answers(undefined);
      yield* minute;
      assert.deepStrictEqual(yield* numbers, []);
      assert.strictEqual(yield* earlier("2025-01-01"), 1);
      assert.deepStrictEqual(yield* World.failures, []);
      yield* minute;
      const now = yield* seen.pipe(asAdmin(admin));
      World.isWith(now ?? undefined, { waiting: 0, failed: 0, entered: 1 });
      const { number } = yield* World.invoiceNow(invoiceId);
      assert.deepStrictEqual(Array.map(now?.latest ?? [], Struct.pick(["number", "kind", "state", "address"])), [
        {
          number: number ?? "",
          kind: "invoice",
          state: "entered",
          address: new URL(`https://app.lexware.de/${number}`),
        },
      ]);
    }),
  );

  test.effect("is asked again when staff have a failed job done again", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* buyer;
      yield* invoice(id);
      yield* answers(refusal);
      yield* minute;
      yield* answers(undefined);
      yield* Effect.forEach(yield* World.failures, (failure) => operation(Failures.retry(failure.id)));
      yield* World.work;
      assert.strictEqual((yield* bills).length, 1);
    }),
  );

  test.effect("is told what each document got of a payment, once it has the document", () =>
    Effect.gen(function* () {
      yield* inUse;
      const admin = yield* addAdmin("Ada");
      const raised = yield* invoice((yield* buyer).id);
      yield* debitNote(raised.id, 10_00);
      yield* World.pay(raised, "one", 100_00);
      yield* answers(World.unreachable);
      yield* minute;
      assert.deepStrictEqual(yield* paid, []);

      yield* answers(undefined);
      // The money for an invoice is for that first, and only then for what came on top of it.
      yield* World.pay(raised, "two");
      yield* minute;
      yield* minute;
      assert.deepStrictEqual(yield* paid, [
        ["invoice", 100_00, true],
        ["invoice", 25_00, true],
        ["debit_note", 10_00, true],
      ]);
      const [first] = yield* World.Outside.use((outside) => Ref.get(outside.paid));
      World.isWith(first?.payment, { paidOn: World.begin, through: "test", reference: "one", strikes: null });
      const now = yield* seen.pipe(asAdmin(admin));
      World.isWith(now ?? undefined, { waiting: 0, failed: 0, entered: 5 });
      assert.deepStrictEqual(now?.latest[0]?.payment, {
        amount: Amount.make(10_00),
        currency: { code: euro, decimals: 2 },
      });
    }),
  );

  test.effect("is told of money that went back, and for which note", () =>
    Effect.gen(function* () {
      yield* inUse;
      const raised = yield* invoice((yield* buyer).id);
      yield* World.pay(raised, "one");
      const payment = Effect.flatMap(inquiry(Billing.staffView(raised.id)), ({ payments }) =>
        Effect.fromOption(Array.head(payments)),
      );
      yield* Payments.refund((yield* payment).id, {
        amount: Positive.make(60_00),
        way: { _tag: "External", reference: "back" },
        reason: "",
        notify: false,
      });
      const { id } = yield* payment;
      yield* Payments.strike(id);
      yield* minute;
      yield* minute;
      const [, credited, struck] = yield* World.Outside.use((outside) => Ref.get(outside.paid));
      World.isWith(credited?.payment, { amount: -60_00, strikes: null });
      World.isWith(credited?.payment.document, { kind: "credit_note" });
      World.isWith(struck?.payment, { amount: -65_00, strikes: { id, reference: "one" } });
      World.isWith(struck?.payment.document, { kind: "invoice" });
    }),
  );

  test.effect("is told of earlier payments when staff ask for that, and of none if it takes none", () =>
    Effect.gen(function* () {
      const raised = yield* invoice((yield* buyer).id);
      yield* World.pay(raised, "one");
      yield* inUse;
      yield* minute;
      assert.deepStrictEqual(yield* paid, []);
      // The document counts once, with what it got.
      assert.strictEqual(yield* earlier("2025-01-01"), 1);
      yield* minute;
      yield* minute;
      assert.deepStrictEqual(yield* paid, [["invoice", 125_00, true]]);
      assert.strictEqual(yield* earlier("2025-01-01"), 0);
    }),
  );

  test.effect("shows what it got only to those who may see invoices", () =>
    Effect.gen(function* () {
      yield* inUse;
      yield* addAdmin("Ada");
      assert.isNull(yield* seen.pipe(asAdmin(yield* addClerk("Ben", ["settings"]))));
      assert.isNotNull(yield* seen.pipe(asAdmin(yield* addClerk("Eva", ["settings", "billing"]))));
    }),
  );
});
