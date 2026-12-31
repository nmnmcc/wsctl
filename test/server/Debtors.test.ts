import { assert, layer } from "@effect/vitest";
import { Array, Effect, Order, String, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Reminder } from "#domain/Debtors";
import type { HoldInput } from "#domain/Hold";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import type { LastMail } from "#domain/Invoices";
import type { Message } from "#domain/Message";
import { Email, Line } from "#domain/Text";
import { computer } from "#plugin/Testing";
import * as Billing from "#server/Billing";
import { Database } from "#server/database/Database";
import * as Debtors from "#server/Debtors";
import * as Holds from "#server/Holds";
import * as InvoiceList from "#server/InvoiceList";
import * as Invoices from "#server/Invoices";
import * as Ledger from "#server/Ledger";
import { inquiry, known, operation } from "#server/Operation";
import * as Payables from "#server/Payables";
import * as Payments from "#server/Payments";
import * as Provisioning from "#server/Provisioning";
import * as Templates from "#server/Templates";

import { answerOf } from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

/** An invoice for some work that is due on a day. */
const invoiceFor = (customerId: CustomerId, due: string, cents = 1000) =>
  World.onAccount(
    customerId,
    Effect.map(
      Invoices.raise({
        lines: [{ kind: "manual", description: "Work", amount: Amount.make(cents), taxable: false, taxClassId: null }],
        due: CalendarDate.make(due),
      }),
      Struct.get("id"),
    ),
  );

const usual: Reminder = { until: null, hasLink: true, isEnclosed: true, templateId: null };
const until = (day: string): Reminder => ({ ...usual, until: CalendarDate.make(day) });

/** Adds a template of the operator's own about invoices. */
const write = (name: string, body: string) =>
  operation(
    Templates.add({
      name: Line.make(name),
      topic: "Invoice",
      drafts: { en: { subject: Line.make("Have you forgotten us?"), body } },
    }),
  );

const numberOf = (id: InvoiceId) => Effect.map(World.invoiceNow(id), Ledger.nameOf);

/** Has an invoice be left alone. */
const put = (invoice: InvoiceId | undefined, hold: HoldInput) =>
  Effect.flatMap(known(Effect.succeed(invoice)), (id) => operation(Billing.withOwnerOf(id)(Holds.put(id, hold))));

const listed = inquiry(Debtors.list({}));

/** A service of a customer whose renewal is not paid, and is suspended on the 18th of February if that stays so. */
const late = Effect.gen(function* () {
  const { email, id: customerId } = yield* World.addCustomer();
  const service = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  yield* World.liveThrough("2025-02-01");
  yield* World.liveThrough("2025-02-16");
  const [invoice] = yield* World.unpaid(customerId);
  return { customerId, email, service, id: (yield* known(Effect.succeed(invoice))).id };
});

/** How many mails of a kind the postman has written into the log. */
const sentOf = (message: Message["_tag"]) =>
  Effect.gen(function* () {
    yield* World.work;
    const { read } = yield* Database;
    return (yield* read.query.emailLogs.findMany({ columns: { id: true }, where: { message } })).length;
  });

/** How much there is of all that a reminder can leave behind. */
const traces = Effect.gen(function* () {
  const { read } = yield* Database;
  const invoices = yield* read.query.invoices.findMany({ columns: { hold: true }, orderBy: { id: "asc" } });
  return {
    holds: Array.map(invoices, ({ hold }) => hold),
    gathered: (yield* read.query.jointPayments.findMany()).length,
    logged: (yield* read.query.activities.findMany({ columns: { id: true } })).length,
    mails: yield* sentOf("PaymentReminder"),
  };
});

layer(Post.layer, { buildPerTest: true })("Customers who are late", (test) => {
  test.effect("are listed with how they pay, which can be by hand", () =>
    Effect.gen(function* () {
      const { customerId, id } = yield* late;
      const wayOf = Effect.map(listed, ({ entries }) => Array.map(entries, Struct.get("way")));
      assert.deepStrictEqual(yield* wayOf, [null]);
      yield* World.onAccount(customerId, Invoices.chooseWay(id, "banktransfer"));
      assert.deepStrictEqual(yield* wayOf, [{ gateway: "banktransfer", method: null }]);
    }),
  );

  test.effect("are listed with what is overdue, beginning with whoever has been late for longest", () =>
    Effect.gen(function* () {
      const { id: ada } = yield* World.addCustomer("Ada Lovelace");
      const { id: charles } = yield* World.addCustomer("Charles Babbage");
      const recent = yield* invoiceFor(ada, "2025-01-20", 2000);
      const oldest = yield* invoiceFor(charles, "2025-01-18", 500);
      const older = yield* invoiceFor(ada, "2025-01-19", 1000);
      // Who is not late yet, and what is not, is not told.
      const { id: grace } = yield* World.addCustomer("Grace Hopper");
      yield* invoiceFor(grace, "2025-03-01");
      yield* invoiceFor(ada, "2025-03-01");
      yield* World.setDay("2025-01-22");

      const { entries, next } = yield* listed;
      assert.isNull(next);
      assert.deepStrictEqual(
        Array.map(entries, ({ count, customer, invoices, owed }) => ({
          name: customer.name,
          count,
          owed: owed.amount,
          invoices: Array.map(invoices, ({ id }) => id),
        })),
        [
          { name: "Charles Babbage", count: 1, owed: 500, invoices: [oldest] },
          { name: "Ada Lovelace", count: 2, owed: 3000, invoices: [older, recent] },
        ],
      );
      assert.deepStrictEqual(entries[0]?.invoices[0]?.contents, [{ _tag: "Other", description: "Work" }]);

      const richest = yield* inquiry(Debtors.list({ order: { by: "balance", isDescending: true } }));
      assert.deepStrictEqual(
        Array.map(richest.entries, ({ customer }) => customer.name),
        ["Ada Lovelace", "Charles Babbage"],
      );
    }),
  );

  test.effect("get one mail about all of their invoices, with one payment for them", () =>
    Effect.gen(function* () {
      const { email, id: ada } = yield* World.addCustomer("Ada Lovelace");
      const ids = yield* Effect.forEach(["2025-01-18", "2025-01-20"], (due) => invoiceFor(ada, due));
      const { id: charles } = yield* World.addCustomer("Charles Babbage");
      const other = yield* invoiceFor(charles, "2025-01-18");
      yield* World.setDay("2025-01-22");

      assert.deepStrictEqual(yield* Debtors.send([...ids, other], usual), []);
      assert.strictEqual(yield* sentOf("PaymentReminder"), 2);
      const { text } = yield* Post.letterTo(email);
      const numbers = yield* Effect.forEach(ids, (id) =>
        Effect.map(World.invoiceNow(id), ({ number }) => number ?? ""),
      );
      for (const number of numbers) assert.include(text, number);
      assert.include(text, "/joint-payments/");

      const { entries } = yield* listed;
      const lasts = Array.flatMap(entries, ({ invoices }) => Array.map(invoices, ({ last }) => last));
      const reminded: LastMail = { what: "reminder", on: CalendarDate.make("2025-01-22") };
      assert.deepStrictEqual(
        lasts,
        Array.makeBy(3, () => reminded),
      );
      // The list that is not by customers says the same.
      const { entries: each } = yield* inquiry(InvoiceList.list({ status: "overdue" }));
      assert.deepStrictEqual(Array.map(each, Struct.get("last")), lasts);
    }),
  );

  test.effect("read before one invoice that it is one, and before several that they are several", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer("Ada Lovelace", { language: "de" });
      const both = yield* Effect.forEach(["2025-01-18", "2025-01-20"], (due) => invoiceFor(ada.id, due));
      const charles = yield* World.addCustomer("Charles Babbage", { language: "de" });
      const only = yield* invoiceFor(charles.id, "2025-01-18");
      yield* World.setDay("2025-01-22");
      yield* Debtors.send([...both, only], usual);
      yield* World.work;
      const numbers = yield* Effect.forEach(both, numberOf);
      assert.include((yield* Post.letterTo(ada.email)).text, `\nRechnungen: ${Array.join(numbers, " und ")}\n`);
      assert.include((yield* Post.letterTo(charles.email)).text, `\nRechnung: ${yield* numberOf(only)}\n`);

      // A payment that staff ask for can be for one alone as well.
      yield* Post.clear;
      const payableId = yield* World.onAccount(charles.id, Payables.join({ invoices: [only] }));
      yield* Post.deliver(
        { _tag: "Customer", id: charles.id },
        { _tag: "PaymentRequested", payableId, isEnclosed: false },
      );
      assert.include((yield* Post.onlyLetter).text, `\nRechnung: ${yield* numberOf(only)}\n`);
    }),
  );

  test.effect("get the words of a template of the operator's own that needs no more than a reminder tells", () =>
    Effect.gen(function* () {
      const { email, id } = yield* World.addCustomer();
      const invoice = yield* invoiceFor(id, "2025-01-18");
      yield* World.setDay("2025-01-22");
      const friendly = yield* write("Friendly", "Please pay {{balance}} for {{invoice}}.\n\n{{link}}");
      const detailed = yield* write("Detailed", "Issued on {{issuedOn}}");
      const offered = yield* inquiry(Templates.wordingFor("Invoice", "PaymentReminder"));
      assert.deepStrictEqual(
        Array.map(offered, ({ name }) => name),
        ["Friendly"],
      );
      const refused = yield* Effect.flip(Debtors.send([invoice], { ...usual, templateId: detailed }));
      assert.strictEqual(refused._tag, "NotFound", "nobody believes that it was sent");

      yield* Debtors.send([invoice], { ...usual, templateId: friendly });
      yield* World.work;
      const { subject, text } = yield* Post.letterTo(email);
      assert.strictEqual(subject, "Have you forgotten us?");
      assert.include(text, "Please pay");
      assert.include(text, yield* numberOf(invoice));
      assert.include(text, "10.00");
    }),
  );

  test.effect("get no link if staff say so", () =>
    Effect.gen(function* () {
      const { email, id } = yield* World.addCustomer();
      const invoice = yield* invoiceFor(id, "2025-01-18");
      yield* World.setDay("2025-01-22");
      yield* Debtors.send([invoice], { ...usual, hasLink: false, isEnclosed: false });
      yield* World.work;
      const { text } = yield* Post.letterTo(email);
      assert.isFalse(String.includes(`/invoices/${invoice}`)(text));
    }),
  );

  test.effect("are not reminded of what is paid, on its way, or collected by others", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const ids = yield* Effect.forEach(
        Array.makeBy(3, () => "2025-01-18"),
        (due) => invoiceFor(id, due),
      );
      const [paid, awaited, collected] = ids;
      yield* World.setDay("2025-01-22");
      yield* World.pay({ customerId: id, id: yield* known(Effect.succeed(paid)) }, "one");
      yield* put(awaited, { _tag: "Payment", until: CalendarDate.make("2025-01-30") });
      yield* put(collected, { _tag: "Collections" });
      const rules = yield* Effect.forEach(ids, (each) =>
        Effect.map(Debtors.send([each], usual), (refused) => Array.map(refused, ({ rule }) => rule)),
      );
      assert.deepStrictEqual(rules, [["invoice_not_unpaid"], ["payment_under_way"], ["invoice_on_hold"]]);
      assert.strictEqual(yield* sentOf("PaymentReminder"), 0);
    }),
  );

  test.effect("are not reminded of what they object to, or have moved the charge of", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const objected = yield* invoiceFor(id, "2025-01-18");
      const moved = yield* invoiceFor(id, "2025-01-18");
      yield* World.setDay("2025-01-22");
      const day = CalendarDate.make("2025-01-30");
      yield* World.onAccount(
        id,
        Effect.flatMap(Ledger.invoiceOf(objected), (invoice) => Holds.question(invoice, day)),
      );
      yield* World.onAccount(
        id,
        Effect.flatMap(Ledger.invoiceOf(moved), (invoice) => Holds.postpone(invoice, day)),
      );
      // With a day on which they pay, the reminder would take the place of what they have said.
      const refused = yield* Debtors.send([objected, moved], until("2025-02-10"));
      assert.deepStrictEqual(Array.dedupe(Array.map(refused, Struct.get("rule"))), ["invoice_on_hold"]);
      assert.strictEqual(refused.length, 2);
      assert.strictEqual(yield* sentOf("PaymentReminder"), 0);
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("The day on which a customer wants to pay", (test) => {
  test.effect(
    "puts off reminders, charges and the suspension until it has passed, and leaves the way to pay open",
    () =>
      Effect.gen(function* () {
        const { customerId, id, service } = yield* late;
        const before = yield* sentOf("InvoiceOverdue");
        yield* Debtors.send([id], until("2025-02-20"));
        assert.deepStrictEqual((yield* World.invoiceNow(id)).hold, {
          _tag: "Promise",
          until: CalendarDate.make("2025-02-20"),
        });
        for (const day of ["2025-02-17", "2025-02-18", "2025-02-19", "2025-02-20"]) yield* World.liveThrough(day);
        assert.strictEqual((yield* World.serviceNow(service.id)).status, "active");
        assert.strictEqual(yield* sentOf("InvoiceOverdue"), before);
        assert.strictEqual(yield* answerOf(Payments.checkout({ customerId, id }, "stripe", computer)), "done");

        yield* World.liveThrough("2025-02-21");
        assert.isNull((yield* World.invoiceNow(id)).hold);
        assert.strictEqual((yield* World.serviceNow(service.id)).status, "suspended");
      }),
  );

  test.effect("gives way to a payment that has begun, and cannot be in the past", () =>
    Effect.gen(function* () {
      const { id } = yield* late;
      const refused = yield* Debtors.send([id], until("2025-02-15"));
      assert.deepStrictEqual(
        Array.map(refused, ({ rule }) => rule),
        ["due_too_early"],
      );
      yield* Debtors.send([id], until("2025-02-20"));
      yield* World.tell({ _tag: "Pending", payableId: id, reference: "debit-1" });
      World.isWith((yield* World.invoiceNow(id)).hold ?? {}, { _tag: "Payment", reference: "debit-1" });
    }),
  );
});

/** What was refused of the work on some invoices, each with its rule. */
const refusedIn = <E, R>(work: Effect.Effect<ReadonlyArray<{ readonly id: InvoiceId; readonly rule: string }>, E, R>) =>
  Effect.map(
    work,
    Array.map(({ id, rule }) => [id, rule]),
  );

layer(Post.layer, { buildPerTest: true })("Several late invoices", (test) => {
  test.effect("are charged before their day, each with what its customer keeps for that", () =>
    Effect.gen(function* () {
      const { customerId, id } = yield* late;
      const { id: other } = yield* World.addCustomer("Charles Babbage");
      const byHand = yield* invoiceFor(other, "2025-02-10");
      yield* World.addPayMethod(customerId);
      const collect = refusedIn(Billing.onEach([id, byHand], Debtors.charge));
      assert.deepStrictEqual(yield* collect, [[byHand, "charge_not_automatic"]]);
      World.isWith(yield* World.invoiceNow(id), { status: "unpaid" });
      yield* World.work;
      World.isWith(yield* World.invoiceNow(id), { status: "paid" });
      World.isWith(yield* World.invoiceNow(byHand), { status: "unpaid" });
      assert.deepStrictEqual(yield* collect, [
        [id, "invoice_not_unpaid"],
        [byHand, "charge_not_automatic"],
      ]);
    }),
  );

  test.effect("have their services suspended before their day, unless something spares them", () =>
    Effect.gen(function* () {
      const { customerId, id, service } = yield* late;
      const forWork = yield* invoiceFor(customerId, "2025-02-10");
      const stop = refusedIn(Billing.onEach([id, forWork], Provisioning.suspendFor));
      yield* put(id, { _tag: "Payment", until: CalendarDate.make("2025-02-20") });
      assert.deepStrictEqual(yield* stop, [
        [id, "services_not_late"],
        [forWork, "services_not_late"],
      ]);
      yield* operation(Billing.withOwnerOf(id)(Holds.release(id)));
      assert.deepStrictEqual(yield* stop, [[forWork, "services_not_late"]]);
      yield* World.work;
      World.isWith(yield* World.serviceNow(service.id), { status: "suspended", suspension: { _tag: "Overdue" } });
      yield* World.pay({ customerId, id }, "one");
      yield* World.work;
      World.isWith(yield* World.serviceNow(service.id), { status: "active" });
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("What a reminder brings with it", (test) => {
  test.effect("is told before, and is what then happens", () =>
    Effect.gen(function* () {
      const { email: first, id, service } = yield* late;
      const { email, id: other } = yield* World.addCustomer("Charles Babbage");
      const theirs = yield* invoiceFor(other, "2025-02-16");
      const ids = [id, theirs];
      const before = yield* traces;
      const { consequences: found, readers } = yield* Debtors.foresee(ids, until("2025-02-20"));
      assert.deepStrictEqual(
        Array.sort(
          Array.flatMap(readers, ({ addresses }) => addresses),
          Order.String,
        ),
        Array.sort([first, email], Order.String),
      );
      assert.deepStrictEqual(
        Array.map(found, (each) => (each._tag === "Suspension" ? { ...each, service: each.service.id } : each)),
        [
          { _tag: "Mails", count: 2 },
          {
            _tag: "Suspension",
            service: service.id,
            from: CalendarDate.make("2025-02-18"),
            to: CalendarDate.make("2025-02-21"),
          },
        ],
      );
      // Nothing of it stays.
      assert.deepStrictEqual(yield* traces, before);

      yield* Debtors.send(ids, until("2025-02-20"));
      assert.strictEqual(yield* sentOf("PaymentReminder"), 2);
      yield* World.liveThrough("2025-02-20");
      assert.strictEqual((yield* World.serviceNow(service.id)).status, "active");
      yield* World.liveThrough("2025-02-21");
      assert.strictEqual((yield* World.serviceNow(service.id)).status, "suspended");
    }),
  );

  test.effect("leaves out what stays as it is, and is refused where the reminder would be", () =>
    Effect.gen(function* () {
      const { customerId, id } = yield* late;
      const { consequences } = yield* Debtors.foresee([id], usual);
      // One mail to one customer says where it goes.
      assert.deepStrictEqual(consequences, [{ _tag: "Mails", count: 1, to: [Email.make("customer0@example.com")] }]);
      yield* World.pay({ customerId, id }, "one");
      assert.strictEqual(yield* answerOf(Debtors.foresee([id], usual)), "invoice_not_unpaid");
    }),
  );
});
