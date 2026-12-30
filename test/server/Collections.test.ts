/** How staff have an unpaid invoice paid, in parts as well, and what they are told of that before. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Ref, String, Struct } from "effect";

import { Amount, Positive } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { Collection } from "#domain/Collecting";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import * as Billing from "#server/Billing";
import * as Collections from "#server/Collections";
import * as Credits from "#server/Credits";
import { Database } from "#server/database/Database";
import * as Invoices from "#server/Invoices";
import { known } from "#server/Operation";

import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

const { Credit, Kept, Link } = Collection.cases;

/** A customer with something to pay with, and an unpaid invoice of $100. */
const owing = Effect.fnUntraced(function* (token?: Parameters<typeof World.addPayMethod>[1]) {
  // What they have as credit does not pay by itself.
  const { id: customerId } = yield* World.addCustomer("Ada Lovelace", { appliesCredit: false });
  yield* World.addPayMethod(customerId, token);
  const { id: payMethodId } = yield* Database.use(({ read }) =>
    known(read.query.payMethods.findFirst({ where: { customerId } })),
  );
  const id = yield* World.onAccount(
    customerId,
    Effect.gen(function* () {
      const line = { description: "Work", amount: Amount.make(100_00), taxable: false, taxClassId: null };
      const draft = yield* Billing.write({ due: CalendarDate.make("2025-02-01"), notes: "", lines: [line] });
      yield* Invoices.publish(draft, false);
      return draft;
    }),
  );
  return { customerId, id, with: (amount: number) => Kept.make({ payMethodId, amount: Positive.make(amount) }) };
});

const addCredit = (id: CustomerId, amount: number) =>
  World.onAccount(
    id,
    Credits.adjust({ _tag: "Given", cause: "goodwill", amount: Amount.make(amount), note: "", notify: false }),
  );

const standing = (id: InvoiceId) => Effect.map(World.invoiceNow(id), Struct.pick(["status", "paid", "credit"]));

const charges = Effect.flatMap(World.Outside, ({ calls }) =>
  Effect.map(Ref.get(calls), Array.filter(String.startsWith("charge"))),
);

layer(World.layer, { buildPerTest: true })("Collecting an invoice", (test) => {
  test.effect("charges a part, and the same part again for the rest", () =>
    Effect.gen(function* () {
      const { id, with: kept } = yield* owing();
      const half = kept(50_00);
      assert.deepStrictEqual(yield* Collections.collect(id, half), { _tag: "Paid", isBooked: true });
      assert.deepStrictEqual(yield* standing(id), { status: "unpaid", paid: 50_00, credit: 0 });
      yield* Collections.collect(id, half);
      assert.deepStrictEqual(yield* standing(id), { status: "paid", paid: 100_00, credit: 0 });
    }),
  );

  test.effect("charges nobody more than is left to pay", () =>
    Effect.gen(function* () {
      const { id, with: kept } = yield* owing();
      assert.strictEqual(yield* answerOf(Collections.collect(id, kept(100_01))), "amount_exceeds_balance");
      assert.strictEqual(yield* answerOf(Collections.foresee(id, kept(100_01))), "amount_exceeds_balance");
      assert.deepStrictEqual(yield* charges, []);
    }),
  );

  test.effect("says in the log how much was declined", () =>
    Effect.gen(function* () {
      const { id, with: kept } = yield* owing("empty");
      yield* Effect.flip(Collections.collect(id, kept(30_00)));
      const failed = yield* Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "desc" } }));
      const amounts = Array.flatMap(failed, ({ activity }) =>
        activity._tag === "ChargeFailed" ? [activity.amount.amount] : [],
      );
      assert.deepStrictEqual(amounts, [Amount.make(30_00)]);
    }),
  );

  test.effect("takes as much of the credit as was asked for, and no more than there is", () =>
    Effect.gen(function* () {
      const { customerId, id } = yield* owing();
      yield* addCredit(customerId, 30_00);
      const credit = (amount: number) => Collections.collect(id, Credit.make({ amount: Positive.make(amount) }));
      assert.deepStrictEqual(yield* credit(20_00), { _tag: "Paid", isBooked: true });
      assert.deepStrictEqual(yield* standing(id), { status: "unpaid", paid: 0, credit: 20_00 });
      assert.strictEqual(yield* answerOf(credit(20_00)), "amount_exceeds_credit");
      assert.deepStrictEqual(yield* standing(id), { status: "unpaid", paid: 0, credit: 20_00 });
    }),
  );

  test.effect("makes a link for the rest, and sends it only if that is wanted", () =>
    Effect.gen(function* () {
      const { id } = yield* owing();
      const made = yield* Collections.collect(id, Link.make({ announce: false }));
      assert.strictEqual(made._tag, "Linked");
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("PaymentRequested"), 0);
      yield* Collections.collect(id, Link.make({ announce: true }));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("PaymentRequested"), 1);
    }),
  );

  test.effect("tells before what it would do, and does nothing of it", () =>
    Effect.gen(function* () {
      const { customerId, id, with: kept } = yield* owing();
      yield* addCredit(customerId, 30_00);
      const { dueOn, number } = yield* World.invoiceNow(id);
      const invoice = { id, number, status: "unpaid", dueOn, hold: null };
      const settled = (to: number) => ({
        _tag: "Settled",
        invoice,
        from: World.dollars(100_00),
        to: World.dollars(to),
      });
      const byCard = yield* Collections.foresee(id, kept(40_00));
      const settledBy = (found: typeof byCard) => Array.filter(found, ({ _tag }) => _tag === "Settled");
      assert.deepStrictEqual<unknown>(settledBy(byCard), [settled(60_00)]);
      const byCredit = yield* Collections.foresee(id, Credit.make({ amount: Positive.make(30_00) }));
      assert.deepStrictEqual<unknown>(settledBy(byCredit), [settled(70_00)]);
      assert.deepStrictEqual<unknown>(
        Array.filter(byCredit, ({ _tag }) => _tag === "Credit"),
        [{ _tag: "Credit", from: World.dollars(30_00), to: World.dollars(0) }],
      );
      assert.deepStrictEqual(yield* Collections.foresee(id, Link.make({ announce: true })), []);
      assert.deepStrictEqual(yield* charges, []);
      assert.deepStrictEqual(yield* standing(id), { status: "unpaid", paid: 0, credit: 0 });
    }),
  );
});
