/** One dispute in full: what was answered, and what became of the money. */
import { Schema, Struct } from "effect";

import { Amount } from "./Amount.ts";
import { DisputeEntry, DisputeOutcome, Evidence } from "./Disputes.ts";
import { Money } from "./Money.ts";
import { PaymentView } from "./Payments.ts";
import { InvoiceName } from "./Reference.ts";

/** Money that moved for the invoices of a disputed payment, with what the provider kept for it. */
export const DisputedMovement = Schema.Struct({
  ...PaymentView.fields,
  fee: Amount,
  /** The invoices that got it, or gave it back. */
  invoices: Schema.Array(InvoiceName),
});
export type DisputedMovement = typeof DisputedMovement.Type;

/** A dispute with the payment that it is about. */
export const DisputeView = Schema.Struct({
  ...DisputeEntry.fields,
  payment: Schema.Struct({
    ...Struct.pick(PaymentView.fields, ["id", "reference", "method", "paidOn"]),
    amount: Money,
  }),
  /** What was written for the bank so far, or a draft from the records of the account. */
  evidence: Evidence,
  /** Whether staff have not written any of it yet. */
  isDraft: Schema.Boolean,
  submittedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Whether staff answer it here. Otherwise they do so at the provider. */
  isAnsweredHere: Schema.Boolean,
  /** Where staff answer it at the provider, if they do so there. */
  link: Schema.NullOr(Schema.String),
  /** What it means for the payment, once it is over. */
  outcome: Schema.NullOr(DisputeOutcome),
  /**
   * What moved for it, the first before the others: the payment, what took it back or brought it again, and what the same
   * invoices got since. The amounts are in the currency of the dispute.
   */
  movements: Schema.Array(DisputedMovement),
});
export type DisputeView = typeof DisputeView.Type;
