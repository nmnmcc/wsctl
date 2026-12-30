import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schema, Struct } from "effect";

import type { CustomerSession } from "#domain/Access";
import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, TransactionId } from "#domain/Ids";
import { OwnPaymentView } from "#domain/OwnPayments";
import { ContactPermission } from "#domain/Vocabulary";
import * as Documents from "#server/documents/Documents";
import * as Invoices from "#server/Invoices";
import { inquiry, ofAccount } from "#server/Operation";
import * as OwnPayments from "#server/OwnPayments";
import * as Payables from "#server/Payables";
import * as Payments from "#server/Payments";
import * as Transactions from "#server/Transactions";

import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

/** Refuses what has more in it than its schema tells. */
const exact = Schema.encodeEffect(OwnPaymentView, { onExcessProperty: "error" });

const viewOf = (
  id: CustomerId,
  payment: TransactionId,
  session: CustomerSession = World.contactOf(id, ContactPermission.literals),
) => Effect.tap(inquiry(ofAccount(id)(OwnPayments.view(session, payment))), exact);

/** The newest movement of the money of a customer. */
const latest = (customerId: CustomerId) =>
  Effect.map(inquiry(Transactions.list({ customerId })), ({ entries: [first] }) => {
    assert(first !== undefined);
    return first.id;
  });

/** Pays an invoice for a service and one for work with one payment, which is a little too much. */
const setting = Effect.gen(function* () {
  yield* World.setDay("2025-01-15");
  const { id: customerId } = yield* World.addCustomer();
  const product = yield* World.addProduct({ prices: { monthly: 1000 } });
  const { invoice } = yield* World.order(customerId, { products: [World.cartProduct(product)] });
  const work = yield* World.onAccount(
    customerId,
    Invoices.raise({
      lines: [
        { kind: "manual", description: "Work", amount: Amount.Amount.make(500), taxable: false, taxClassId: null },
      ],
      due: World.begin,
    }),
  );
  const joint = yield* World.onAccount(customerId, Payables.gatherOwn({ invoices: [invoice.id, work.id] }));
  yield* World.tell({
    _tag: "Paid",
    payableId: joint,
    reference: "ch_1",
    amount: World.dollars(1700),
    fee: World.dollars(0),
    kept: null,
  });
  yield* World.work;
  return { customerId, invoice, work, payment: yield* latest(customerId) };
});

layer(World.layer, { buildPerTest: true })("The page of a payment", (test) => {
  test.effect("says which invoices got how much, what became credit, and until when that lasts what was paid", () =>
    Effect.gen(function* () {
      const { customerId, invoice, payment, work } = yield* setting;
      const view = yield* viewOf(customerId, payment);
      World.isWith(view, {
        kind: "payment",
        reference: "ch_1",
        amount: World.dollars(1700),
        credit: World.dollars(200),
        isStruck: false,
        taken: null,
        related: [],
      });
      assert.deepStrictEqual(Array.map(view.invoices, Struct.pick(["amount", "id", "status"])), [
        { id: invoice.id, status: "paid", amount: World.dollars(1000) },
        { id: work.id, status: "paid", amount: World.dollars(500) },
      ]);
      const month = CalendarDate.make("2025-02-15");
      assert.deepStrictEqual(Array.map(view.paidFor, Struct.pick(["next", "state", "until"])), [
        {
          state: { _tag: "Service", status: "active", waitsUntil: null },
          until: month,
          next: { day: month, price: World.dollars(1000) },
        },
      ]);
    }),
  );

  test.effect("tells what is due next only to whoever sees the services", () =>
    Effect.gen(function* () {
      const { customerId, payment } = yield* setting;
      const { paidFor } = yield* viewOf(customerId, payment, World.contactOf(customerId, ["billing"]));
      assert.deepStrictEqual(Array.map(paidFor, Struct.get("next")), [null]);
    }),
  );

  test.effect("leads to what went back of it, whose page leads to the payment", () =>
    Effect.gen(function* () {
      const { customerId, payment, work } = yield* setting;
      yield* Payments.refund(payment, {
        amount: Amount.Positive.make(300),
        way: { _tag: "External", reference: "back" },
        invoiceId: work.id,
        reason: "",
        notify: false,
      });
      const refund = yield* latest(customerId);
      assert.deepStrictEqual(Array.map((yield* viewOf(customerId, payment)).related, Struct.get("id")), [refund]);
      const back = yield* viewOf(customerId, refund);
      World.isWith(back, { kind: "refund", amount: World.dollars(-300), paidFor: [] });
      assert.deepStrictEqual(Array.map(back.related, Struct.get("id")), [payment]);
      assert.deepStrictEqual(Array.map(back.invoices, Struct.pick(["amount", "id"])), [
        { id: work.id, amount: World.dollars(-300) },
      ]);
    }),
  );

  test.effect("says of one that was no payment that it was none", () =>
    Effect.gen(function* () {
      const { customerId, payment } = yield* setting;
      yield* Payments.strike(payment);
      World.isWith(yield* viewOf(customerId, payment), { isStruck: true, paidFor: [] });
      // What takes it out of the books is nothing that a customer has done or got.
      assert.strictEqual(yield* answerOf(viewOf(customerId, yield* latest(customerId))), "NotFound");
    }),
  );

  test.effect("and its receipts are for nobody else, nor for an invoice that got nothing of it", () =>
    Effect.gen(function* () {
      const { customerId, invoice, payment } = yield* setting;
      const { id: stranger } = yield* World.addCustomer();
      const receiptFor = (id: CustomerId, invoiceId?: typeof invoice.id) =>
        inquiry(ofAccount(id)(Documents.ownReceiptPdf(payment, invoiceId)));
      const other = yield* World.onAccount(
        customerId,
        Invoices.raise({
          lines: [
            { kind: "manual", description: "Later", amount: Amount.Amount.make(100), taxable: false, taxClassId: null },
          ],
          due: World.begin,
        }),
      );
      const answers = yield* Effect.all([
        answerOf(viewOf(stranger, payment)),
        answerOf(receiptFor(stranger)),
        answerOf(receiptFor(stranger, invoice.id)),
        answerOf(receiptFor(customerId, other.id)),
      ]);
      assert.deepStrictEqual(answers, ["NotFound", "NotFound", "NotFound", "NotFound"]);
    }),
  );
});
