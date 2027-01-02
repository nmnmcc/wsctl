/** A payment that staff look up at its provider, and what of it is in the books. */
import { Schema } from "effect";

import { DisputeId, TransactionId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { Unvalued } from "./MoneyMoved.ts";
import { CustomerName, InvoiceName } from "./Reference.ts";
import { Line } from "./Text.ts";

/** What the provider calls the payment, as it stands on its pages and in its mails. */
export const PaymentSought = Schema.Struct({ reference: Line });
export type PaymentSought = typeof PaymentSought.Type;

export const PaymentStanding = Schema.Literals(["paid", "pending", "failed", "unfinished", "foreign"]);
export type PaymentStanding = typeof PaymentStanding.Type;

/** The entry that the books have of it: money that moved, or a dispute. */
export const BookedAs = Schema.TaggedUnion({ Payment: { id: TransactionId }, Dispute: { id: DisputeId } });
export type BookedAs = typeof BookedAs.Type;

export const FoundMovement = Schema.Struct({
  /** `Paid` is the payment itself, `Refunded` what was paid back of it, and `Disputed` what the payer wants back. */
  kind: Schema.Literals(["Paid", "Refunded", "Disputed"]),
  /** What the provider calls it. */
  reference: Schema.String,
  /** What came in the words of the provider, such as `0.0015 BTC`, if it does not know what that is worth. */
  amount: Schema.Union([Money, Unvalued]),
  /** Nothing if the books do not have it, or not as it stands now. */
  booked: Schema.NullOr(BookedAs),
});
export type FoundMovement = typeof FoundMovement.Type;

export const FoundPayment = Schema.Struct({
  /** What the provider calls the payment, which may be another name than the one it was asked for. */
  reference: Schema.String,
  /**
   * `unfinished` is one that the customer has begun and not finished, and `foreign` one that wsctl did not begin, such as
   * that of another shop with the same account.
   */
  standing: PaymentStanding,
  amount: Money,
  /** What was charged or debited, such as `Visa •••• 4242`, or empty if the provider does not tell. */
  method: Schema.String,
  /** Why it failed, in the words of the provider, or empty. */
  reason: Schema.String,
  customer: Schema.NullOr(CustomerName),
  /** What it is for. */
  invoices: Schema.Array(InvoiceName),
  movements: Schema.Array(FoundMovement),
});
export type FoundPayment = typeof FoundPayment.Type;
