/** Debits that the operator collects through their own bank: the mandate, the file, the money, and what comes back. */
import { assert, it, layer } from "@effect/vitest";
import { Array, Effect, Option, pipe, Record, Redacted, Schema, Stream, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { bankDay } from "#domain/BankDays";
import { addDays, CalendarDate, daysUntil } from "#domain/CalendarDate";
import { MandateInput } from "#domain/Debits";
import type { CustomerId, DebitFileId, InvoiceId } from "#domain/Ids";
import { GatewayName } from "#domain/Modules";
import { CurrencyCode } from "#domain/Text";
import * as BankEntries from "#server/BankEntries";
import * as Currencies from "#server/Currencies";
import { Database } from "#server/database/Database";
import * as DebitFiles from "#server/DebitFiles";
import { dueAfter, madeAhead, referenceOf } from "#server/Debits";
import * as Erasure from "#server/Erasure";
import * as Finality from "#server/Finality";
import * as Invoices from "#server/Invoices";
import * as Mandates from "#server/Mandates";
import * as Merging from "#server/Merging";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as OwnInvoices from "#server/OwnInvoices";
import * as Payments from "#server/Payments";
import * as Workbench from "#server/Workbench";

import { byHand, statement } from "../support/bank.ts";
import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const own = GatewayName.make("sepadebit");
const euro = CurrencyCode.make("EUR");

const settings = {
  creditor: "Müller & Söhne Hosting",
  identifier: "DE98ZZZ09999999999",
  account: "DE89370400440532013000",
  bic: "",
  noticeDays: 3,
};

/** What is said to staff who connect their bank with something else in it. */
const save = (values: Partial<typeof settings>) =>
  Desk.answerOf(Payments.saveGateway({ name: "sepadebit", enabled: true, settings: { ...settings, ...values } }));

/** An operator who takes debits, and a customer who pays in euros. The 15th of January 2025 is a Wednesday. */
const begun = Effect.gen(function* () {
  yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 1 }));
  yield* Payments.saveGateway({ name: "sepadebit", enabled: true, settings });
  return yield* World.addCustomer("Ada Lovelace", { currency: euro });
});

const invoiceFor = (customerId: CustomerId, amount: number) =>
  World.onAccount(
    customerId,
    Invoices.raise({
      lines: [
        { kind: "manual", description: "Work", amount: Amount.Amount.make(amount), taxable: false, taxClassId: null },
      ],
      due: World.begin,
    }),
  );

const input = (values: Partial<typeof MandateInput.Encoded> = {}) =>
  Effect.orDie(
    Schema.decodeEffect(MandateInput)({
      holder: "Ada Lovelace",
      number: "FR76 3000 6000 0112 3456 7890 189",
      address: null,
      ...values,
    }),
  );

/** What the address of the page where a mandate is given ends with. */
const tokenIn = (url: URL) => Redacted.make(pipe(url.pathname, String.split("/"), Array.lastNonEmpty));

/** Gives a mandate as a customer does who wants to keep the method. */
const keeps = Effect.fnUntraced(function* (customerId: CustomerId, values?: Partial<typeof MandateInput.Encoded>) {
  const { begun: way, note } = yield* Payments.beginKeeping(customerId, own, { side: "customer" });
  assert(way._tag === "Redirect");
  const { url } = yield* Mandates.give(tokenIn(way.url), yield* input(values), "en", "192.0.2.7");
  yield* Payments.finishKeeping(customerId, own, Record.fromEntries(url.searchParams), note);
  const [method] = yield* inquiry(ofAccount(customerId)(Payments.methods));
  return yield* known(Effect.succeed(method));
});

const debits = Effect.map(inquiry(DebitFiles.list({})), Struct.get("entries"));
const files = Effect.map(inquiry(DebitFiles.files({})), Struct.get("entries"));
const onlyFile = Effect.flatMap(files, ([file]) => known(Effect.succeed(file)));

const written = (id: DebitFileId) =>
  Effect.flatMap(inquiry(DebitFiles.content(id)), ({ content }) => content.pipe(Stream.decodeText(), Stream.mkString));

/** An invoice that is paid with a debit, whose file has been handed in at the bank. */
const handedIn = Effect.gen(function* () {
  const { id } = yield* begun;
  const { id: method } = yield* keeps(id);
  const invoice = yield* invoiceFor(id, 4900);
  yield* Payments.pay({ customerId: id, id: invoice.id }, method);
  yield* World.liveThrough("2025-01-16");
  const file = yield* onlyFile;
  yield* operation(DebitFiles.handIn(file.id));
  return { customerId: id, invoiceId: invoice.id, file };
});

const statusOf = (id: InvoiceId) => Effect.map(World.invoiceNow(id), Struct.get("status"));

it("tells the day on which the file that is made by itself has a debit taken", () => {
  for (const index of Array.range(0, 800)) {
    const today = addDays(CalendarDate.make("2025-01-01"), index);
    for (const noticeDays of [1, 3, 14]) {
      const day = dueAfter(today, noticeDays);
      assert.isAtLeast(daysUntil(today, day), noticeDays);
      const made = Array.findFirst(
        Array.makeBy(40, (after) => bankDay(addDays(today, after + 1), madeAhead)),
        (one) => one >= day,
      );
      assert.deepStrictEqual(made, Option.some(day));
    }
  }
});

layer(World.layer, { buildPerTest: true })("A debit through the own bank", (test) => {
  test.effect("begins with a mandate, whose words and account are kept, and which is a payment method then", () =>
    Effect.gen(function* () {
      const { id } = yield* begun;
      const { begun: way } = yield* Payments.beginKeeping(id, own, { side: "customer" });
      assert(way._tag === "Redirect");
      const token = tokenIn(way.url);
      World.isWith(yield* Mandates.look(token), {
        _tag: "Open",
        customer: "Ada Lovelace",
        creditor: { name: "Müller & Söhne Hosting", company: "", taxId: "", country: null, area: "", address: [] },
        creditorId: "DE98ZZZ09999999999",
        noticeDays: 3,
        needsAddress: false,
        first: null,
      });
      World.isWith(yield* keeps(id), { gateway: own, label: "FR •••• 0189" });
      const { read } = yield* Database;
      const mandates = yield* read.query.mandates.findMany();
      assert.lengthOf(mandates, 1);
      World.isWith(mandates[0], { holder: "Ada Lovelace", ip: "192.0.2.7", language: "en", endedAt: null });
      assert.include(mandates[0]?.agreement ?? "", "DE98ZZZ09999999999");
      assert.include(mandates[0]?.agreement ?? "", "you authorise (A) Müller & Söhne Hosting");
      assert.include(mandates[0]?.agreement ?? "", "3 days before each debit");
    }),
  );

  test.effect("is taken by nobody whose page is too old, or who has made it up", () =>
    Effect.gen(function* () {
      yield* begun;
      World.isWith(yield* Mandates.look(Redacted.make("nobody")), { _tag: "Over" });
      const refused = Mandates.give(Redacted.make("nobody"), yield* input(), "en", "192.0.2.7");
      assert.strictEqual(yield* Desk.answerOf(refused), "link_expired");
    }),
  );

  test.effect("wants an address if one of the banks is outside the European Economic Area", () =>
    Effect.gen(function* () {
      const { id } = yield* begun;
      const swiss = { number: "CH93 0076 2011 6238 5295 7" };
      assert.isTrue(Option.isNone(Schema.decodeOption(MandateInput)({ holder: "Ada", address: null, ...swiss })));
      const address = {
        country: "CH",
        area: "",
        locality: "Zürich",
        district: "",
        postcode: "8001",
        sortingCode: "",
        lines: ["Bahnhofstrasse 1"],
      };
      yield* keeps(id, { ...swiss, address });
      const { id: method } = yield* known(
        Effect.map(inquiry(ofAccount(id)(Payments.methods)), (methods) => methods[0]),
      );
      const invoice = yield* invoiceFor(id, 100);
      yield* Payments.pay({ customerId: id, id: invoice.id }, method);
      yield* World.liveThrough("2025-01-16");
      const content = yield* Effect.flatMap(onlyFile, (file) => written(file.id));
      assert.include(content, "<Ctry>CH</Ctry>");
      assert.include(content, "Zuerich");
    }),
  );

  test.effect("is announced, waits for its file, and pays the invoice on the day on which the bank takes it", () =>
    Effect.gen(function* () {
      const { id } = yield* begun;
      const { id: method } = yield* keeps(id);
      const invoice = yield* invoiceFor(id, 4900);
      yield* Payments.pay({ customerId: id, id: invoice.id }, method);
      // Three days later it is a Saturday.
      World.isWith((yield* debits)[0], { state: "waiting", dueOn: "2025-01-20", account: "FR •••• 0189", file: null });
      World.isWith((yield* World.invoiceNow(invoice.id)).hold ?? undefined, { _tag: "Payment", until: "2025-01-25" });
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("PaymentPending"), 1);
      const seen = Effect.map(inquiry(ofAccount(id)(OwnInvoices.view(invoice.id))), Struct.get("awaited"));
      World.isWith((yield* seen) ?? undefined, { gateway: own, on: "2025-01-20" });
      assert.deepStrictEqual(yield* inquiry(DebitFiles.waiting), [
        {
          gateway: own,
          count: 1,
          total: { amount: Amount.Amount.make(4900), currency: { code: euro, decimals: 2 } },
          dueOn: CalendarDate.make("2025-01-20"),
          day: CalendarDate.make("2025-01-20"),
        },
      ]);

      yield* World.liveThrough("2025-01-16");
      const file = yield* onlyFile;
      World.isWith(file, { state: "made", day: "2025-01-20", handInBy: "2025-01-17", count: 1 });
      const content = yield* written(file.id);
      for (const part of [
        `<MsgId>${file.name}</MsgId>`,
        "<PmtMtd>DD</PmtMtd>",
        "<ReqdColltnDt>2025-01-20</ReqdColltnDt>",
        "<Nm>Mueller + Soehne Hosting</Nm>",
        "<IBAN>DE89370400440532013000</IBAN>",
        "<IBAN>FR7630006000011234567890189</IBAN>",
        "<DtOfSgntr>2025-01-15</DtOfSgntr>",
        '<InstdAmt Ccy="EUR">49.00</InstdAmt>',
      ]) {
        assert.include(content, part);
      }
      const admin = yield* Desk.addAdmin("Grace");
      const { entries } = yield* inquiry(Workbench.list({})).pipe(Desk.asAdmin(admin));
      World.isWith(
        Array.findFirst(entries, ({ what }) => what._tag === "DebitFile").pipe(Option.getOrThrow, Struct.get("what")),
        { name: file.name, count: 1 },
      );

      yield* operation(DebitFiles.handIn(file.id));
      yield* World.liveThrough("2025-01-17");
      assert.strictEqual(yield* statusOf(invoice.id), "unpaid");
      yield* World.liveThrough("2025-01-20");
      assert.strictEqual(yield* statusOf(invoice.id), "paid");
      World.isWith(yield* onlyFile, { state: "collected" });
      World.isWith((yield* debits)[0], { state: "taken" });
      // Nothing is entered twice.
      yield* World.liveThrough("2025-01-21");
      assert.lengthOf(yield* files, 1);
    }),
  );

  test.effect(
    "goes into another file if nobody has handed the first one in, and none does so with a file at the bank",
    () =>
      Effect.gen(function* () {
        const { id } = yield* begun;
        const { id: method } = yield* keeps(id);
        const invoice = yield* invoiceFor(id, 4900);
        yield* Payments.pay({ customerId: id, id: invoice.id }, method);
        yield* World.liveThrough("2025-01-16");
        const former = yield* onlyFile;
        yield* World.liveThrough("2025-01-20");
        const now = yield* onlyFile;
        assert.notStrictEqual(now.id, former.id);
        World.isWith(now, { state: "made", day: "2025-01-22" });
        yield* operation(DebitFiles.handIn(now.id));
        assert.strictEqual(yield* Desk.answerOf(operation(DebitFiles.withdraw(now.id))), "debit_file_handed_in");
      }),
  );

  test.effect("is not taken if the invoice was paid in another way meanwhile", () =>
    Effect.gen(function* () {
      const { id } = yield* begun;
      const { id: method } = yield* keeps(id);
      const invoice = yield* invoiceFor(id, 4900);
      yield* Payments.pay({ customerId: id, id: invoice.id }, method);
      yield* World.pay(invoice, "by hand");
      yield* World.liveThrough("2025-01-16");
      assert.deepStrictEqual(yield* files, []);
      World.isWith((yield* debits)[0], { state: "dropped" });
      const day = CalendarDate.make("2025-01-20");
      assert.strictEqual(yield* Desk.answerOf(DebitFiles.make({ gateway: own, day })), "debits_nothing_due");
    }),
  );

  test.effect("is taken only on a day on which banks settle, and of which the bank hears in time", () =>
    Effect.gen(function* () {
      yield* begun;
      for (const day of ["2025-01-15", "2025-01-18", "2025-04-18"]) {
        assert.strictEqual(
          yield* Desk.answerOf(DebitFiles.make({ gateway: own, day: CalendarDate.make(day) })),
          "debit_day_closed",
        );
      }
    }),
  );

  test.effect(
    "that comes back before its day leaves the invoice unpaid, and an account that is closed is not tried again",
    () =>
      Effect.gen(function* () {
        const { customerId, invoiceId } = yield* handedIn;
        const [debit] = yield* debits;
        assert(debit !== undefined);
        yield* DebitFiles.giveBack(debit.id, "account");
        World.isWith(yield* World.invoiceNow(invoiceId), { status: "unpaid", hold: null });
        World.isWith((yield* debits)[0], { state: "returned", returned: "account" });
        assert.deepStrictEqual(yield* inquiry(ofAccount(customerId)(Payments.methods)), []);
        yield* World.liveThrough("2025-01-20");
        assert.strictEqual(yield* statusOf(invoiceId), "unpaid");
        assert.strictEqual(yield* Desk.answerOf(DebitFiles.giveBack(debit.id, "other")), "debit_over");
      }),
  );

  test.effect("that comes back after it has paid takes the payment back, also by what the bank writes", () =>
    Effect.gen(function* () {
      const { customerId, file, invoiceId } = yield* handedIn;
      yield* World.liveThrough("2025-01-20");
      assert.strictEqual(yield* statusOf(invoiceId), "paid");
      const [debit] = yield* debits;
      assert(debit !== undefined);
      const reading = { ...byHand, isAutomatic: true };
      const lines = [
        { name: "", amount: "49.00", text: `Sammler ${file.name}`, on: "2025-01-20" },
        { name: "Ada Lovelace", amount: "-49.00", text: `EREF+${referenceOf(debit.id)} AM04`, on: "2025-01-23" },
      ];
      yield* World.setDay("2025-01-23");
      assert.deepStrictEqual(yield* BankEntries.enter(statement(lines, "EUR"), reading), {
        entered: 1,
        matched: 1,
        returned: 1,
      });
      World.isWith((yield* debits)[0], { state: "returned", returned: "funds" });
      assert.strictEqual(yield* statusOf(invoiceId), "unpaid");
      // There was no money this time. The account is good for the next one.
      assert.lengthOf(yield* inquiry(ofAccount(customerId)(Payments.methods)), 1);
      assert.deepStrictEqual(yield* BankEntries.enter(statement(lines, "EUR"), reading), {
        entered: 0,
        matched: 0,
        returned: 0,
      });
    }),
  );

  test.effect("goes with the account of its customer into another one", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* handedIn;
      const { id } = yield* World.addCustomer("Ada Lovelace", { currency: euro });
      const merger = { otherId: customerId, remains: "this", facts: {}, answers: {} } as const;
      yield* operation(Merging.mergeAs(id, merger));
      yield* World.liveThrough("2025-01-20");
      World.isWith(yield* World.invoiceNow(invoiceId), { status: "paid", customerId: id });
      yield* World.onAccount(id, Finality.finish());
      World.isWith((yield* debits)[0]?.customer, { id });
      assert.lengthOf(yield* inquiry(ofAccount(id)(Payments.methods)), 1);
    }),
  );

  test.effect(
    "is proven by its mandate for some time after the account is erased, and by none that was never used",
    () =>
      Effect.gen(function* () {
        const { customerId } = yield* handedIn;
        yield* keeps(customerId, { number: "NL91 ABNA 0417 1643 00" });
        yield* World.liveThrough("2025-01-20");
        yield* World.onAccount(customerId, Erasure.erase(true));
        yield* World.work;
        const { read } = yield* Database;
        const left = read.query.mandates.findMany({ columns: { ending: true, endedAt: true } });
        assert.deepStrictEqual(Array.map(yield* left, Struct.get("ending")), ["FR •••• 0189"]);
        yield* World.liveThrough("2026-03-19");
        assert.lengthOf(yield* left, 1);
        yield* World.liveThrough("2026-03-21");
        assert.lengthOf(yield* left, 0);
      }),
  );

  test.effect("needs a mandate that was used within three years", () =>
    Effect.gen(function* () {
      const { customerId } = yield* handedIn;
      yield* World.liveThrough("2025-01-20");
      const methods = inquiry(ofAccount(customerId)(Payments.methods));
      yield* World.liveThrough("2028-01-20");
      assert.lengthOf(yield* methods, 1);
      yield* World.liveThrough("2028-01-21");
      assert.lengthOf(yield* methods, 0);
    }),
  );

  test.effect("is not begun with an account that takes none", () =>
    Effect.gen(function* () {
      yield* begun;
      assert.strictEqual(yield* save({ account: "DE88370400440532013000" }), "iban_wrong");
      assert.strictEqual(yield* save({ identifier: "DE97ZZZ09999999999" }), "creditor_id_wrong");
    }),
  );
});
