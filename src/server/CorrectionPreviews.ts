/**
 * Credit notes and debit notes before they are issued, also those for money that goes back: what would be on them, and
 * what would come of them.
 */
import { Array, Effect } from "effect";

import * as Amount from "#domain/Amount";
import { Consequence, type CorrectionPreview } from "#domain/Consequences";
import { CorrectionInput } from "#domain/Corrections";
import type { InvoiceId, TransactionId } from "#domain/Ids";
import type { Refund } from "#domain/Payments";

import * as Billing from "./Billing.ts";
import * as Ledger from "./Ledger.ts";
import { accountMoney } from "./Operation.ts";
import * as OwnCorrections from "./OwnCorrections.ts";
import * as Payables from "./Payables.ts";
import * as Payments from "./Payments.ts";
import * as Transactions from "./Transactions.ts";

/** What is left to pay of an invoice, unless it was withdrawn or is not to be paid. */
const leftOf = ({ status, ...invoice }: Ledger.Invoice): Amount.Amount =>
  status === "unpaid" ? Ledger.balanceOf(invoice) : Amount.zero;

/** Issues a correction as in earnest, reads it as its customer would, and takes it back. */
export const of = Effect.fn("CorrectionPreviews.of")(function* (id: InvoiceId, input: CorrectionInput) {
  const customerId = yield* Payables.ownerOf(id);
  const { consequences, seen } = yield* Transactions.witnessed(
    customerId,
    [id],
    Effect.gen(function* () {
      const before = yield* Ledger.invoiceOf(id);
      const note = yield* OwnCorrections.view(
        yield* CorrectionInput.match(input, {
          Credit: (written) => Billing.credit(id, written),
          Debit: (written) => Billing.debit(id, written),
        }),
      );
      const after = yield* Ledger.invoiceOf(id);
      return {
        note,
        // What is taken back is on the note. Whoever writes one wants to know what is left.
        settled:
          before.status === "unpaid" && after.status !== "cancelled"
            ? ({
                _tag: "Settled",
                invoice: note.invoice ?? { id, number: after.number, status: after.status },
                from: yield* accountMoney(leftOf(before)),
                to: yield* accountMoney(leftOf(after)),
              } as const)
            : null,
      };
    }),
  );
  const { note, settled } = seen;
  return {
    note,
    consequences:
      settled === null
        ? consequences
        : [settled, ...Array.filter(consequences, (each) => !Consequence.guards.Relief(each))],
  } satisfies CorrectionPreview;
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
