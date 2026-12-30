import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Ref, Schema, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { OwnCorrectionView } from "#domain/Corrections";
import type { CorrectionId, CustomerId, InvoiceId } from "#domain/Ids";
import { Failure } from "#plugin/index";
import * as Billing from "#server/Billing";
import * as CreditRefunds from "#server/CreditRefunds";
import * as Invoices from "#server/Invoices";
import * as Ledger from "#server/Ledger";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OwnCorrections from "#server/OwnCorrections";

import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

const cents = (amount: number) => Amount.Amount.make(amount);

const invoiceOf = (customerId: CustomerId, amount: number) =>
  Effect.map(
    World.onAccount(
      customerId,
      Invoices.raise({
        lines: [
          {
            kind: "manual",
            description: `Work for ${amount}`,
            amount: cents(amount),
            taxable: false,
            taxClassId: null,
          },
        ],
        due: World.begin,
      }),
    ),
    Struct.get("id"),
  );

/** Pays an invoice, or a part of it, with a card at the provider. */
const payOnline = (id: InvoiceId, reference: string, amount: number) =>
  World.tell({
    _tag: "Paid",
    payableId: id,
    reference,
    method: "Visa •••• 4242",
    amount: World.dollars(amount),
    fee: World.dollars(0),
    kept: null,
  });

/** Has staff take back some of the only line of an invoice, which answers with the note. */
const credit = (id: InvoiceId, amount: number) =>
  Effect.gen(function* () {
    const { lines } = yield* inquiry(Billing.staffView(id));
    const [line] = lines;
    assert(line !== undefined);
    return yield* operation(
      Billing.withOwnerOf(id)(
        Billing.credit(id, {
          lines: [{ id: line.id, amount: cents(amount) }],
          reason: "One hour less",
          time: null,
          notify: false,
        }),
      ),
    );
  });

const viewOf = (customerId: CustomerId, id: CorrectionId) =>
  inquiry(ofAccount(customerId)(OwnCorrections.view(id))).pipe(
    Effect.tap(Schema.encodeEffect(OwnCorrectionView, { onExcessProperty: "error" })),
  );

const sendBack = (customerId: CustomerId, id: CorrectionId) =>
  World.onAccount(customerId, CreditRefunds.order(id)).pipe(World.asCustomer(customerId), answerOf);

const refunds = Effect.map(
  Effect.flatMap(World.Outside, ({ calls }) => Ref.get(calls)),
  Array.filter(String.startsWith("refund ")),
);

/** What happened to the credit of a note: each change, and what was left of it then. */
const usesOf = (customerId: CustomerId, id: CorrectionId) =>
  Effect.map(viewOf(customerId, id), ({ uses }) =>
    Array.map(uses, ({ amount, left, reason }) => `${reason._tag} ${amount} ${left}`),
  );

/** An invoice of 86 dollars that was paid with a card, of which a note has given back the half. */
const setting = Effect.gen(function* () {
  yield* World.setDay("2025-01-15");
  yield* World.setRules({ applyCredit: false, creditPaidOut: true });
  const { id: customerId } = yield* World.addCustomer();
  const invoiceId = yield* invoiceOf(customerId, 8600);
  yield* payOnline(invoiceId, "card-1", 8600);
  return { customerId, invoiceId, note: yield* credit(invoiceId, 4300) };
});

layer(World.layer, { buildPerTest: true })("The credit of a credit note", (test) => {
  test.effect("goes back to the card that has paid, if its customer wants that", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId, note } = yield* setting;
      const before = yield* viewOf(customerId, note);
      World.isWith(before, { destination: { _tag: "Credit" }, underWay: null });
      assert.deepStrictEqual(before.back, {
        amount: World.dollars(4300),
        ways: [{ gateway: "stripe", method: "Visa •••• 4242" }],
      });
      assert.strictEqual(yield* sendBack(customerId, note), "done");
      World.isWith(yield* viewOf(customerId, note), { back: null, underWay: World.dollars(4300) });
      yield* World.work;
      assert.deepStrictEqual(yield* refunds, ["refund card-1"]);
      World.isWith(yield* viewOf(customerId, note), {
        destination: { _tag: "Refund", gateway: "stripe", method: "Visa •••• 4242" },
        back: null,
        underWay: null,
      });
      assert.deepStrictEqual(yield* usesOf(customerId, note), ["InvoiceReduced 4300 4300", "RefundTaken -4300 0"]);
      // Nothing else is taken back of the invoice for that, and its money is there once.
      World.isWith(yield* World.invoiceNow(invoiceId), { status: "paid", payable: 4300, paid: 4300, credit: 0 });
      assert.strictEqual(yield* World.creditOf(customerId), 0);
      assert.strictEqual(yield* World.mailsOf("PaymentRefunded"), 1);
      const { entries } = yield* inquiry(ofAccount(customerId)(OwnCorrections.list({})));
      assert.deepStrictEqual(Array.map(entries, Struct.get("id")), [note]);
    }),
  );

  test.effect("pays for nothing else from the moment on which it is to go back, and goes back once", () =>
    Effect.gen(function* () {
      const { customerId, note } = yield* setting;
      const answers = yield* Effect.all([sendBack(customerId, note), sendBack(customerId, note)], {
        concurrency: "unbounded",
      });
      assert.sameMembers([...answers], ["done", "credit_not_there"]);
      assert.strictEqual(yield* World.creditOf(customerId), 0);
      const other = yield* invoiceOf(customerId, 4300);
      const paid = World.onAccount(customerId, Billing.useCredit(other, Amount.Positive.make(4300)));
      assert.notStrictEqual(yield* answerOf(paid), "done");
      yield* World.work;
      yield* World.work;
      assert.deepStrictEqual(yield* refunds, ["refund card-1"]);
      assert.strictEqual(yield* World.creditOf(customerId), 0);
    }),
  );

  test.effect("is used after the credit that was there before it, and goes back as far as it is left", () =>
    Effect.gen(function* () {
      const { customerId, note } = yield* setting;
      yield* World.onAccount(customerId, Ledger.grant(cents(1000), { _tag: "Adjusted", note: "Sorry" }));
      const other = yield* invoiceOf(customerId, 1500);
      yield* World.onAccount(customerId, Billing.useCredit(other, Amount.Positive.make(1500)));
      assert.deepStrictEqual(yield* usesOf(customerId, note), ["InvoiceReduced 4300 4300", "Applied -1500 2800"]);
      World.isWith((yield* viewOf(customerId, note)).back ?? undefined, { amount: World.dollars(2800) });
      yield* sendBack(customerId, note);
      yield* World.work;
      // What staff have given stays.
      assert.strictEqual(yield* World.creditOf(customerId), 1000);
      assert.deepStrictEqual((yield* usesOf(customerId, note)).at(-1), "RefundTaken -2800 0");
    }),
  );

  test.effect("is there again if the provider refuses, and can be sent back later", () =>
    Effect.gen(function* () {
      const { customerId, note } = yield* setting;
      const { trouble } = yield* World.Outside;
      yield* sendBack(customerId, note);
      yield* Ref.set(trouble, new Failure.ModuleError({ reason: "Refused", detail: "The card is closed." }));
      yield* World.work;
      yield* Ref.set(trouble, undefined);
      assert.strictEqual(yield* World.creditOf(customerId), 4300);
      const view = yield* viewOf(customerId, note);
      World.isWith(view, { destination: { _tag: "Credit" }, underWay: null });
      World.isWith(view.back ?? undefined, { amount: World.dollars(4300) });
      assert.deepStrictEqual(yield* usesOf(customerId, note), [
        "InvoiceReduced 4300 4300",
        "RefundTaken -4300 0",
        "PayoutReturned 4300 4300",
      ]);
      assert.strictEqual(yield* sendBack(customerId, note), "done");
      yield* World.work;
      assert.strictEqual(yield* World.creditOf(customerId), 0);
    }),
  );

  test.effect("goes back only as far as the card has paid, whatever else the invoice was paid with", () =>
    Effect.gen(function* () {
      yield* World.setRules({ applyCredit: false, creditPaidOut: true });
      const { id: customerId } = yield* World.addCustomer();
      yield* World.onAccount(customerId, Ledger.grant(cents(4000), { _tag: "Adjusted", note: "" }));
      const invoiceId = yield* invoiceOf(customerId, 10_000);
      yield* World.onAccount(customerId, Billing.useCredit(invoiceId, Amount.Positive.make(4000)));
      yield* payOnline(invoiceId, "card-1", 6000);
      const first = yield* credit(invoiceId, 5000);
      const second = yield* credit(invoiceId, 5000);
      World.isWith(yield* World.invoiceNow(invoiceId), { status: "refunded" });
      yield* sendBack(customerId, first);
      // The card has paid no more than this beside what is on its way already.
      World.isWith((yield* viewOf(customerId, second)).back ?? undefined, { amount: World.dollars(1000) });
      yield* sendBack(customerId, second);
      yield* World.work;
      assert.strictEqual(yield* World.creditOf(customerId), 4000);
      World.isWith(yield* World.invoiceNow(invoiceId), { status: "refunded", paid: 0, credit: 0 });
      assert.isNull((yield* viewOf(customerId, second)).back);
    }),
  );

  test.effect("stays where the operator pays none out, where a transfer has paid, and for anybody else", () =>
    Effect.gen(function* () {
      const { customerId, note } = yield* setting;
      const { id: stranger } = yield* World.addCustomer();
      assert.strictEqual(yield* sendBack(stranger, note), "NotFound");
      const byTransfer = yield* invoiceOf(customerId, 2000);
      yield* World.pay(yield* World.invoiceNow(byTransfer), "transfer-1");
      const other = yield* credit(byTransfer, 500);
      assert.isNull((yield* viewOf(customerId, other)).back);
      assert.strictEqual(yield* sendBack(customerId, other), "credit_not_there");
      yield* World.setRules({ applyCredit: false });
      assert.isNull((yield* viewOf(customerId, note)).back);
      assert.strictEqual(yield* sendBack(customerId, note), "credit_not_paid_out");
      assert.isTrue(Option.isNone(Array.head(yield* refunds)));
    }),
  );
});
