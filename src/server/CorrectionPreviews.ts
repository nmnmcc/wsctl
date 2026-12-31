/**
 * What corrects an invoice before it is issued, also the credit notes for money that goes back: what would be on it, and
 * what would come of it. A dispute that is given up corrects it as well, without a document.
 */
import { Array, Effect, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { Consequence } from "#domain/Consequences";
import { Correcting, type CorrectingPreview } from "#domain/Correcting";
import type { OwnCorrectionView } from "#domain/Corrections";
import type { DisputeId, InvoiceId, TransactionId } from "#domain/Ids";
import type { Refund } from "#domain/Payments";

import * as Billing from "./Billing.ts";
import { Database } from "./database/Database.ts";
import * as Disputes from "./Disputes.ts";
import * as Ledger from "./Ledger.ts";
import { accountMoney, inquiry, known } from "./Operation.ts";
import * as OwnCorrections from "./OwnCorrections.ts";
import * as Payables from "./Payables.ts";
import * as Payments from "./Payments.ts";
import * as Rewriting from "./Rewriting.ts";
import * as Transactions from "./Transactions.ts";
import * as Withdrawals from "./Withdrawals.ts";

const creditNoteOf = ({ amount, number }: OwnCorrectionView): Consequence => ({
  _tag: "CreditNote",
  number,
  of: { ...amount, amount: Amount.negate(amount.amount) },
});

/** Corrects an invoice as in earnest, reads both as they are then, and takes it back. */
export const of = Effect.fn("CorrectionPreviews.of")(function* (id: InvoiceId, input: Correcting) {
  const { consequences, seen } = yield* Transactions.witnessed(
    yield* Payables.ownerOf(id),
    [id],
    Effect.gen(function* () {
      const { read } = yield* Database;
      const waiting = yield* Billing.waitingOrders(id);
      const before = yield* Ledger.invoiceOf(id);
      if (!before.isFinal) return yield* Ledger.refuse("invoice_not_final");
      const replacementId = yield* Correcting.match(input, {
        Credit: (written) => Effect.as(Billing.credit(id, written), null),
        Debit: (written) => Effect.as(Billing.debit(id, written), null),
        Replace: (written) => Rewriting.replace(id, written),
        Cancel: (written) => Effect.as(Withdrawals.cancelInvoice(id, written), null),
      });
      const note = yield* known(
        read.query.corrections.findFirst({ where: { invoiceId: id }, columns: { id: true }, orderBy: { id: "desc" } }),
      );
      return {
        note: yield* OwnCorrections.view(note.id),
        invoice: yield* Billing.staffView(id),
        replacement: replacementId === null ? null : yield* Billing.staffView(replacementId),
        orders: yield* Withdrawals.cancelledAmong(waiting),
      };
    }),
  );
  const { orders, ...documents } = seen;
  return {
    ...documents,
    consequences: [
      ...orders,
      ...(seen.replacement === null ? [] : [creditNoteOf(seen.note)]),
      // What becomes of the invoice itself is on it, as the new one is there to see.
      ...Array.filter(
        consequences,
        (each) =>
          !("invoice" in each && each.invoice.id === id) &&
          !Consequence.guards.Mails(each) &&
          !Consequence.guards.Bill(each),
      ),
    ],
  } satisfies CorrectingPreview;
});

/** What it would bring with it to pay something back. The payment provider is not asked for that. */
export const ofRefund = Effect.fn("CorrectionPreviews.ofRefund")(function* (
  id: TransactionId,
  { way, ...refund }: Refund,
) {
  const { consequences, seen } = yield* Transactions.witnessed(
    yield* Payments.ownerOf(id),
    [],
    Effect.gen(function* () {
      const made = yield* Payments.bookBack(id, {
        ...refund,
        // The provider gives the refund a number only once there is one.
        way: way._tag === "Gateway" ? { _tag: "External", reference: "–" } : way,
      });
      return yield* Effect.forEach(yield* Payments.called(made), ({ number, total }) =>
        Effect.map(accountMoney(total), (sum): Consequence => ({ _tag: "CreditNote", number, of: sum })),
      );
    }),
  );
  return [...seen, ...consequences];
});

/** What it would bring with it to give a dispute up, as far as that is decided here. */
export const ofAcceptance = Effect.fn("CorrectionPreviews.ofAcceptance")(function* (id: DisputeId) {
  const dispute = yield* Disputes.answerable(id);
  if (!dispute.takesBack) return [];
  const paid = yield* inquiry(
    Database.use(({ read }) =>
      read.query.allocations.findMany({
        where: { transactionId: dispute.transactionId },
        columns: { invoiceId: true },
      }),
    ),
  );
  return yield* Transactions.foreseen(
    dispute.customerId,
    Array.map(paid, Struct.get("invoiceId")),
    Disputes.takeBack(dispute),
  ).pipe(
    // The credit that came of the payment is spent, so that it stays in the books.
    Effect.catchIf(
      (error) => error._tag === "Refused" && error.rule === "customers_credit_covers",
      () => Effect.succeed([]),
    ),
  );
});
