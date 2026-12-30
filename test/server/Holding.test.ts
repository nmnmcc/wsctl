import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Holding as Asked } from "#domain/Hold";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import * as Billing from "#server/Billing";
import { Database } from "#server/database/Database";
import * as Filing from "#server/Filing";
import * as Holding from "#server/Holding";
import * as Holds from "#server/Holds";
import * as Invoices from "#server/Invoices";
import * as Notes from "#server/Notes";
import { inquiry, known, operation } from "#server/Operation";

import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const day = (written: string) => CalendarDate.make(written);

const usual: Omit<Asked, "respite"> = { ticketId: null, note: "", notify: false };
const later = (until: string): Asked => ({ ...usual, respite: { _tag: "Later", until: day(until) } });
const awaited = (until: string): Asked => ({ ...usual, respite: { _tag: "Payment", until: day(until) } });
const collected: Asked = { ...usual, respite: { _tag: "Collections" } };

/** A service whose renewal is due on the 15th of February, is not paid, and suspends it on the 18th. */
const late = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const service = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  yield* World.liveThrough("2025-02-01");
  yield* World.liveThrough("2025-02-16");
  const [invoice] = yield* World.unpaid(customerId);
  yield* World.work;
  yield* Post.clear;
  return { customerId, service, id: (yield* known(Effect.succeed(invoice))).id };
});

const invoiceFor = (customerId: CustomerId) =>
  World.onAccount(
    customerId,
    Effect.map(
      Invoices.raise({
        lines: [{ kind: "manual", description: "Work", amount: Amount.make(1000), taxable: false, taxClassId: null }],
        due: day("2025-02-16"),
      }),
      Struct.get("id"),
    ),
  );

/** What it brings with it to leave some alone, in short. */
const foreseen = (ids: ReadonlyArray<InvoiceId>, asked: Asked) =>
  Effect.map(
    Holding.foresee(ids, asked),
    Array.map((each) => {
      if (each._tag === "Suspension") return `suspended ${each.from}, now ${each.to}`;
      return each._tag === "Pursuit" ? `pursued from ${each.from}` : each._tag;
    }),
  );

const activities = Effect.map(
  inquiry(Database.use(({ read }) => read.query.activities.findMany({ columns: { id: true } }))),
  Array.length,
);

layer(Post.layer, { buildPerTest: true })("What staff leave alone", (test) => {
  test.effect("is due later, or awaited, or collected by others, and its services go on meanwhile", () =>
    Effect.gen(function* () {
      const { id, service } = yield* late;
      const before = yield* activities;
      assert.deepStrictEqual(yield* foreseen([id], later("2025-03-01")), [
        "pursued from 2025-02-22",
        "suspended 2025-02-18, now 2025-03-04",
      ]);
      assert.deepStrictEqual(yield* foreseen([id], awaited("2025-02-20")), [
        "pursued from 2025-02-21",
        "suspended 2025-02-18, now 2025-02-21",
      ]);
      assert.deepStrictEqual(yield* foreseen([id], collected), ["pursued from null", "suspended 2025-02-18, now null"]);
      // Nothing of it stays.
      assert.strictEqual(yield* activities, before);
      World.isWith(yield* World.invoiceNow(id), { dueOn: "2025-02-15", hold: null });

      assert.deepStrictEqual(yield* Holding.hold([id], collected), []);
      World.isWith(yield* World.invoiceNow(id), { dueOn: "2025-02-15", hold: { _tag: "Collections" } });
      // Whoever gives more time collects it themselves again.
      yield* Holding.hold([id], later("2025-03-01"));
      World.isWith(yield* World.invoiceNow(id), { dueOn: "2025-03-01", hold: null });
      yield* World.liveThrough("2025-03-03");
      World.isWith(yield* World.serviceNow(service.id), { status: "active" });
      yield* World.liveThrough("2025-03-04");
      World.isWith(yield* World.serviceNow(service.id), { status: "suspended" });
    }),
  );

  test.effect("is told with the reason where the rules forbid it, and the others are done", () =>
    Effect.gen(function* () {
      const { customerId, id } = yield* late;
      const { id: other } = yield* World.addCustomer("Charles Babbage");
      const theirs = yield* invoiceFor(other);
      const debited = yield* invoiceFor(customerId);
      yield* World.tell({ _tag: "Pending", payableId: debited, reference: "debit-1" });
      yield* World.pay({ id, customerId }, "one");
      assert.sameDeepMembers(yield* Holding.hold([id, theirs, debited], collected), [
        { id, rule: "invoice_not_unpaid" },
        // Otherwise nobody would understand what the processor tells of its payment later.
        { id: debited, rule: "invoice_on_hold" },
      ]);
      World.isWith(yield* World.invoiceNow(theirs), { hold: { _tag: "Collections" } });
      assert.strictEqual(yield* Desk.answerOf(Holding.foresee([theirs, id], collected)), "invoice_not_unpaid");
    }),
  );

  test.effect("has a ticket and a note that say why", () =>
    Effect.gen(function* () {
      const { customerId, id } = yield* late;
      const { id: other } = yield* World.addCustomer("Charles Babbage");
      const second = yield* invoiceFor(customerId);
      const admin = yield* Desk.addAdmin("Grace");
      const department = yield* Desk.addDepartment("Billing");
      const ticket = yield* Desk.open(customerId, department);
      const foreign = yield* Desk.open(other, department);
      const asGrace = Desk.asAdmin(admin);
      const about = inquiry(Billing.staffView(id)).pipe(asGrace);
      const asked = { ...awaited("2025-02-20"), note: "Salary comes on the 20th.", ticketId: ticket.id };

      assert.deepStrictEqual(yield* Holding.hold([id, second], asked).pipe(asGrace), []);
      assert.deepStrictEqual(Array.map((yield* about).tickets, Struct.get("id")), [ticket.id]);
      assert.sameMembers(Array.map((yield* Desk.staffView(admin, ticket.id)).invoices, Struct.get("id")), [id, second]);
      const { entries } = yield* inquiry(Notes.list({ about: id })).pipe(asGrace);
      assert.deepStrictEqual(Array.map(entries, Struct.get("title")), ["Awaited payment"]);
      // The customer reads neither of them.
      assert.deepStrictEqual((yield* Desk.view(customerId, ticket.number)).invoices, []);

      // It is about the last one, and one of somebody else is not there.
      const next = yield* Desk.open(customerId, department);
      yield* Holding.hold([id], { ...asked, ticketId: next.id }).pipe(asGrace);
      yield* Holding.hold([id], { ...collected, ticketId: foreign.id }).pipe(asGrace);
      assert.deepStrictEqual(Array.map((yield* about).tickets, Struct.get("id")), [next.id]);
      World.isWith((yield* World.invoiceNow(id)).hold ?? {}, { _tag: "Payment" });

      // A ticket that goes to somebody else says nothing about it any more.
      yield* operation(Filing.move(next.id, { customerId: other, contactId: null })).pipe(asGrace);
      assert.deepStrictEqual((yield* about).tickets, []);
    }),
  );

  test.effect("is told to its customer if staff want that, as long as it is so", () =>
    Effect.gen(function* () {
      const { customerId, id } = yield* late;
      const { number } = yield* World.invoiceNow(id);
      const told = (asked: Asked) =>
        Effect.gen(function* () {
          yield* Post.clear;
          yield* Holding.hold([id], { ...asked, notify: true });
          yield* Post.send;
          return yield* Post.onlyLetter;
        });
      const postponed = yield* told(later("2025-03-01"));
      assert.include(postponed.subject, `Invoice ${number}, now due on 1 Mar 2025`);
      assert.include(postponed.text, "Suspension on: 4 Mar 2025");
      const expected = yield* told(awaited("2025-03-10"));
      assert.include(expected.subject, `Invoice ${number}, payment expected by 10 Mar 2025`);
      assert.include(expected.text, "Suspension on: 11 Mar 2025");
      const given = yield* told(collected);
      assert.include(given.subject, `Invoice ${number}, handed over to collection`);
      assert.notInclude(given.text, "Suspension on");

      yield* Post.clear;
      yield* Holding.hold([id], { ...collected, notify: true });
      yield* operation(Billing.withOwnerOf(id)(Holds.release(id)));
      yield* Post.send;
      assert.isEmpty(yield* Post.letters);
      assert.strictEqual((yield* World.invoiceNow(id)).customerId, customerId);
    }),
  );
});
