/** The receipt of one payment at another address than those of the account. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Layer, Ref, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { Collection } from "#domain/Collecting";
import type { CustomerId, InvoiceId, PayableId } from "#domain/Ids";
import { Email } from "#domain/Text";
import { computer } from "#plugin/Testing";
import * as Billing from "#server/Billing";
import * as Collections from "#server/Collections";
import { Database } from "#server/database/Database";
import { enclosures } from "#server/documents/Documents";
import * as Invoices from "#server/Invoices";
import * as Ledger from "#server/Ledger";
import { inquiry, known, ofAccount } from "#server/Operation";
import * as OwnInvoices from "#server/OwnInvoices";
import * as Payables from "#server/Payables";
import * as Payments from "#server/Payments";

import { addContact, answerOf } from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const books = Email.make("books@example.net");
const owner = Email.make("customer0@example.com");
const wanted = { email: books, language: "de" } as const;

const invoiceFor = (customerId: CustomerId, amount: number) =>
  Effect.map(
    World.onAccount(
      customerId,
      Invoices.raise({
        lines: [
          { kind: "manual", description: "Work", amount: Amount.Amount.make(amount), taxable: false, taxClassId: null },
        ],
        due: World.begin,
      }),
    ),
    Struct.get("id"),
  );

/** A customer with two unpaid invoices, and one payment for both. */
const joint = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const ids = yield* Effect.forEach([1000, 2000], (amount) => invoiceFor(customerId, amount));
  return { customerId, ids, id: yield* World.onAccount(customerId, Payables.gatherOwn({ invoices: ids })) };
});

const paid = (payableId: PayableId, amount: number, reference = "payment-1") =>
  ({ _tag: "Paid", payableId, reference, amount: World.dollars(amount), fee: World.dollars(0), kept: null }) as const;

/** Whom the mails about paid invoices went to. */
const told = Effect.gen(function* () {
  yield* World.work;
  return Array.map(yield* Post.letters, Struct.get("recipient"));
});

const kept = Database.use(({ read }) => read.query.receiptAddresses.findMany());

const receiptFor = (customerId: CustomerId, id: InvoiceId, email: Email) =>
  inquiry(ofAccount(customerId)(OwnInvoices.receiptFor(id, { email, language: "en" })));

layer(Layer.provideMerge(Post.layer, Layer.provide(enclosures, World.layer)), { buildPerTest: true })(
  "A receipt for another address",
  (test) => {
    test.effect(
      "goes there once all is paid, and to those of the account as ever, with nothing that lets anybody in",
      () =>
        Effect.gen(function* () {
          const { customerId, id } = yield* joint;
          yield* Payments.checkout({ customerId, id, receipt: wanted }, "stripe", computer);
          assert.notInclude(yield* told, books);

          yield* World.tell(paid(id, 3000));
          yield* World.work;
          const receipt = yield* Post.letterTo(books);
          assert.include(receipt.subject, "INV-1 und INV-2 von Ada Lovelace, ");
          assert.lengthOf(receipt.enclosures, 2);
          assert.notMatch(`${receipt.text} ${receipt.html}`, /\/(login|invoices|joint-payments|pay|account)\b/);
          // One for each invoice.
          assert.strictEqual(
            Array.countBy(yield* told, (address) => address === owner),
            2,
          );
          assert.lengthOf(yield* kept, 0);
        }),
    );

    test.effect("belongs to one attempt: whoever pays in another way later says it anew", () =>
      Effect.gen(function* () {
        const { customerId, id, ids } = yield* joint;
        const [first, second] = ids;
        assert(first !== undefined && second !== undefined);
        yield* Payments.checkout({ customerId, id, receipt: wanted }, "stripe", computer);
        assert.lengthOf(yield* kept, 1);

        // The one is paid by itself, and the other with what is kept.
        yield* World.addPayMethod(customerId);
        const [method] = yield* inquiry(ofAccount(customerId)(Payments.methods));
        yield* Payments.pay({ customerId, id: first }, (yield* known(Effect.succeed(method))).id);
        assert.lengthOf(yield* kept, 0);
        yield* World.pay(yield* World.invoiceNow(second), "payment-2");
        // The owner hears of each payment all the same.
        assert.include(yield* told, owner);
        assert.notInclude(yield* told, books);
      }),
    );

    test.effect("is not kept of a charge that was declined", () =>
      Effect.gen(function* () {
        const { customerId, id } = yield* joint;
        const { trouble } = yield* World.Outside;
        yield* World.addPayMethod(customerId, "empty");
        const [method] = yield* inquiry(ofAccount(customerId)(Payments.methods));
        const { id: methodId } = yield* known(Effect.succeed(method));
        yield* Effect.exit(Payments.pay({ customerId, id, receipt: wanted }, methodId));
        yield* Ref.set(trouble, undefined);
        assert.lengthOf(yield* kept, 0);
      }),
    );

    test.effect(
      "is one more, so an address of the account that gets it anyway is none, and that of others is not found",
      () =>
        Effect.gen(function* () {
          const { customerId, ids } = yield* joint;
          const [id] = ids;
          assert(id !== undefined);
          yield* addContact(customerId, { email: Email.make("office@example.com"), copies: ["invoice"] });
          assert.isNull(yield* receiptFor(customerId, id, owner));
          assert.isNull(yield* receiptFor(customerId, id, Email.make("office@example.com")));
          World.isWith((yield* receiptFor(customerId, id, books)) ?? {}, { email: books });
          const { id: stranger } = yield* World.addCustomer("Charles Babbage");
          assert.strictEqual(yield* answerOf(receiptFor(stranger, id, books)), "NotFound");
        }),
    );

    test.effect("is not sent if staff take the credit of the customer for it after that", () =>
      Effect.gen(function* () {
        const { customerId, ids } = yield* joint;
        const [id] = ids;
        assert(id !== undefined);
        yield* World.setRules({ applyCredit: false });
        yield* World.onAccount(customerId, Ledger.grant(Amount.Amount.make(1000), { _tag: "Adjusted", note: "Gift" }));
        yield* Payments.checkout({ customerId, id, receipt: wanted }, "stripe", computer);
        yield* Collections.collect(id, Collection.cases.Credit.make({ amount: Amount.Positive.make(1000) }));
        World.isWith(yield* World.invoiceNow(id), { status: "paid" });
        assert.include(yield* told, owner);
        assert.notInclude(yield* told, books);
      }),
    );

    test.effect("comes also for what credit has paid", () =>
      Effect.gen(function* () {
        const { customerId, id } = yield* joint;
        yield* World.setRules({ applyCredit: false });
        yield* World.onAccount(customerId, Ledger.grant(Amount.Amount.make(3000), { _tag: "Adjusted", note: "Gift" }));
        yield* World.onAccount(customerId, Billing.payFromCredit(id, wanted));
        assert.include(yield* told, books);
      }),
    );
  },
);
