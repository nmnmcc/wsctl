/**
 * The four ways in which staff correct an invoice that was issued: less of it, more of it, another one in its place, or
 * nothing of it at all. Each is a document of its own, which they see before they issue it.
 */
import { Schema } from "effect";

import { Consequences } from "./Consequences.ts";
import { CreditNoteInput, DebitNoteInput, OwnCorrectionView } from "./Corrections.ts";
import { InvoiceReplacement, StaffInvoiceView, Withdrawal } from "./Invoices.ts";

export const Correcting = Schema.TaggedUnion({
  Credit: CreditNoteInput.fields,
  Debit: DebitNoteInput.fields,
  Replace: InvoiceReplacement.fields,
  Cancel: Withdrawal.fields,
});
export type Correcting = typeof Correcting.Type;

/** What would be issued now, and what comes of it. */
export const CorrectingPreview = Schema.Struct({
  /** The credit note, or the debit note. */
  note: OwnCorrectionView,
  /** The invoice as it would be then. */
  invoice: StaffInvoiceView,
  /** The one that would take its place. */
  replacement: Schema.NullOr(StaffInvoiceView),
  consequences: Consequences,
});
export type CorrectingPreview = typeof CorrectingPreview.Type;
