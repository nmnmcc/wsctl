/**
 * Payments that a customer has questioned at their bank or at the payment
 * provider, and what the operator answers.
 */
import { Schema, Struct } from "effect";

import { CustomerId, DisputeId, InvoiceId, TransactionId } from "./Ids.ts";
import { GatewayName } from "./Modules.ts";
import { Money } from "./Money.ts";
import { ordering } from "./Page.ts";
import { CustomerName, InvoiceName } from "./Reference.ts";
import { Notes } from "./Text.ts";

/**
 * Where a dispute stands: the operator can still `answer` it, it `waits` for
 * the bank, the provider or the customer, or it is over. A lost one has taken
 * the money back.
 */
export const DisputeState = Schema.Literals(["answer", "waits", "won", "lost"]);
export type DisputeState = typeof DisputeState.Type;

/**
 * What a dispute that is over means for the payment: it is in the books, it
 * was taken out of them, the provider gives it back as a refund, or staff
 * decide, as only a part of it can be taken back.
 */
export const DisputeOutcome = Schema.Literals(["won", "takenBack", "refunded", "left"]);
export type DisputeOutcome = typeof DisputeOutcome.Type;

/** Why a payment is disputed, as every provider that says so means it. */
export const DisputeCause = Schema.Literals([
  /** Whoever has paid says that it was not them. */
  "unauthorized",
  "unrecognized",
  "not_received",
  "not_as_described",
  "duplicate",
  "wrong_amount",
  /** They wait for a refund. */
  "not_refunded",
  "cancelled",
  /** The bank has given a debit back, such as for lack of money. */
  "debit_returned",
]);
export type DisputeCause = typeof DisputeCause.Type;

const text = (most: number) => Notes.check(Schema.isMaxLength(most));

/** What the operator shows the bank. Each is text that the provider passes on as it is. */
export const Evidence = Schema.Struct({
  /** What was sold, and how it was delivered. */
  productDescription: text(20_000),
  customerName: text(5000),
  customerEmailAddress: text(5000),
  billingAddress: text(5000),
  /** When the service was given, or for which time. */
  serviceDate: text(5000),
  /** That the customer used the service: sign-ins, uses and their addresses. */
  accessActivityLog: text(20_000),
  cancellationPolicyDisclosure: text(20_000),
  refundPolicyDisclosure: text(20_000),
  /** Whatever else speaks for the operator. */
  uncategorizedText: text(20_000),
});
export type Evidence = typeof Evidence.Type;

/** What staff answer: the evidence, and whether it goes to the bank now, after which it can change no more. */
export const Answer = Schema.Struct({ evidence: Evidence, submit: Schema.Boolean });
export type Answer = typeof Answer.Type;

/** A line in the list of disputes. */
export const DisputeEntry = Schema.Struct({
  id: DisputeId,
  customer: CustomerName,
  gateway: GatewayName,
  /** The provider's name for the dispute. */
  reference: Schema.String,
  amount: Money,
  /** Why the customer disputes it, in the words of the provider. */
  reason: Schema.String,
  /** The same in ours, if they say one of these. */
  cause: Schema.NullOr(DisputeCause),
  state: DisputeState,
  /** Until when it can be answered, if it can. */
  dueBy: Schema.NullOr(Schema.DateTimeUtc),
  /** The invoices that the payment was for. */
  invoices: Schema.Array(InvoiceName),
  createdAt: Schema.DateTimeUtc,
});
export type DisputeEntry = typeof DisputeEntry.Type;

/** One that is not over, as it is told of the payment or the customer that it is about. */
export const OpenDispute = Schema.Struct(Struct.pick(DisputeEntry.fields, ["id", "amount", "state", "dueBy"]));
export type OpenDispute = typeof OpenDispute.Type;

/** A dispute with the payment that it is about. */
export const DisputeView = Schema.Struct({
  ...DisputeEntry.fields,
  payment: Schema.Struct({ id: TransactionId, reference: Schema.String, amount: Money }),
  /** What was written for the bank so far, or a draft from the records of the account. */
  evidence: Evidence,
  submittedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Whether staff answer it here. Otherwise they do so at the provider. */
  isAnsweredHere: Schema.Boolean,
  /** Where staff answer it at the provider, if they do so there. */
  link: Schema.NullOr(Schema.String),
  /** What it means for the payment, once it is over. */
  outcome: Schema.NullOr(DisputeOutcome),
});
export type DisputeView = typeof DisputeView.Type;

/**
 * By the moment until which staff can answer. What they cannot answer any more comes after that: first what the bank
 * still decides about, and then what is over, the newest before the others.
 */
export const DisputeOrder = ordering({
  traits: { dueBy: "number" },
  usual: { by: "dueBy", isDescending: false },
});

export const DisputeFilter = Schema.Struct({
  state: Schema.optionalKey(DisputeState),
  customerId: Schema.optionalKey(CustomerId),
  invoiceId: Schema.optionalKey(InvoiceId),
  ...DisputeOrder.fields,
});
export type DisputeFilter = typeof DisputeFilter.Type;
