/** Payments that staff look up at their provider, and how the books catch up with it. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import { InvoiceId, PayableId } from "#domain/Ids";
import type { Event, Known } from "#server/modules/Gateway";
import { refused } from "#server/modules/ModuleError";
import * as PaymentLookup from "#server/PaymentLookup";

import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

/** An invoice for $10 that nobody has told wsctl was paid. */
const unpaid = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const product = World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }));
  const { invoice } = yield* World.order(customerId, { products: [product] });
  return { customerId, invoiceId: invoice.id };
});

const paid = (payableId: PayableId) =>
  ({
    _tag: "Paid",
    payableId,
    reference: "pi_1",
    amount: World.dollars(1000),
    fee: World.dollars(50),
    kept: null,
    method: "Visa •••• 4242",
  }) as const;
const refunded = { _tag: "Refunded", payment: "pi_1", reference: "re_1", amount: World.dollars(300) } as const;
const disputed = {
  _tag: "Disputed",
  payment: "pi_1",
  reference: "du_1",
  amount: World.dollars(200),
  reason: "fraudulent",
  state: "waits",
  dueBy: null,
  fee: null,
  takesBack: true,
} as const;

const known = (events: ReadonlyArray<Event>, changes: Partial<Known> = {}): Known => ({
  name: "pi_1",
  amount: World.dollars(1000),
  isOurs: true,
  events,
  ...changes,
});

const telling = (told: Known) => World.stripeWith({ lookUp: () => Effect.succeed(told) });
const find = (told: Known) => PaymentLookup.find("stripe", "ch_1").pipe(telling(told));
const book = (told: Known) => PaymentLookup.book("stripe", "ch_1").pipe(telling(told));

layer(World.layer, { buildPerTest: true })("Payments that are looked up at the provider", (test) => {
  test.effect("say what of them is missing in the books, which then catch up with it", () =>
    Effect.gen(function* () {
      const { customerId, invoiceId } = yield* unpaid;
      const told = known([paid(invoiceId), refunded, disputed]);
      const before = yield* find(told);
      World.isWith(before, { standing: "paid", reference: "pi_1", method: "Visa •••• 4242", reason: "" });
      assert.strictEqual(before.customer?.id, customerId);
      assert.deepStrictEqual(Array.map(before.invoices, Struct.get("id")), [invoiceId]);
      assert.deepStrictEqual(
        Array.map(before.movements, ({ booked, kind, reference }) => [kind, reference, booked]),
        [
          ["Paid", "pi_1", null],
          ["Refunded", "re_1", null],
          ["Disputed", "du_1", null],
        ],
      );

      yield* book(told);
      yield* book(told);
      World.isWith(yield* World.invoiceNow(invoiceId), { paid: 700 });
      const after = yield* find(told);
      assert.deepStrictEqual(
        Array.map(after.movements, ({ booked }) => booked?._tag),
        ["Payment", "Payment", "Dispute"],
      );

      // The books follow a dispute as far as they have heard of it.
      const over = known([paid(invoiceId), { ...disputed, state: "lost" }]);
      assert.isNull((yield* find(over)).movements.at(-1)?.booked);
      yield* book(over);
      assert.isNotNull((yield* find(over)).movements.at(-1)?.booked);
      World.isWith(yield* World.invoiceNow(invoiceId), { paid: 500 });
    }),
  );

  test.effect("say how they stand if nothing has moved, and that nobody began them here", () =>
    Effect.gen(function* () {
      const { invoiceId: payableId } = yield* unpaid;
      const own = { payableId, reference: "pi_1" };
      const standings = yield* Effect.forEach(
        [
          known([{ _tag: "Pending", ...own }]),
          known([{ _tag: "Failed", ...own, reason: "Insufficient funds." }]),
          known([]),
          known([], { isOurs: false }),
        ],
        (told) => Effect.map(find(told), ({ invoices, reason, standing }) => [standing, reason, invoices.length]),
      );
      assert.deepStrictEqual(standings, [
        ["pending", "", 1],
        ["failed", "Insufficient funds.", 1],
        ["unfinished", "", 0],
        ["foreign", "", 0],
      ]);
      yield* book(known([{ _tag: "Failed", ...own, reason: "Insufficient funds." }]));
      World.isWith(yield* World.invoiceNow(payableId), { paid: 0, status: "unpaid" });
    }),
  );

  test.effect("take nothing back that never came in, as a debit that failed is told", () =>
    Effect.gen(function* () {
      const { invoiceId: payableId } = yield* unpaid;
      const failed = { _tag: "Failed", payableId, reference: "pi_1", reason: "refer_to_payer" } as const;
      const told = known([failed, { ...disputed, amount: World.dollars(1000), state: "lost" }]);
      World.isWith(yield* find(told), { standing: "failed", movements: [] });
      yield* book(told);
      World.isWith(yield* World.invoiceNow(payableId), { paid: 0 });

      yield* book(known([paid(payableId)]));
      World.isWith(yield* World.invoiceNow(payableId), { paid: 1000 });
      const { movements } = yield* find(told);
      assert.deepStrictEqual(
        Array.map(movements, ({ booked, kind }) => [kind, booked]),
        [["Disputed", null]],
      );
      yield* book(told);
      World.isWith(yield* World.invoiceNow(payableId), { paid: 0 });
    }),
  );

  test.effect("are refused with the reason if they cannot be booked, or nobody can be asked about them", () =>
    Effect.gen(function* () {
      const gone = PayableId.make(InvoiceId.make("019b3a5e-0000-7000-8000-00000000002a"));
      World.isWith(yield* find(known([paid(gone)])), { customer: null, standing: "paid" });
      assert.strictEqual(yield* answerOf(book(known([paid(gone)]))), "invoice_unknown");
      assert.strictEqual(yield* answerOf(PaymentLookup.find("stripe", "pi_1")), "module_unavailable");
      assert.deepStrictEqual(yield* PaymentLookup.providers, []);
      const unknown = World.stripeWith({ lookUp: () => refused("No such payment.") });
      assert.deepStrictEqual(yield* PaymentLookup.providers.pipe(unknown), ["stripe"]);
      World.isWith(yield* Effect.flip(PaymentLookup.find("stripe", "pi_2").pipe(unknown)), {
        detail: "No such payment.",
      });
    }),
  );
});
