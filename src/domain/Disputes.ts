/**
 * Payments that a customer has questioned at their bank or at the payment
 * provider, and what the operator answers.
 */
import { Array, Schema, SchemaIssue, String, Struct } from "effect";

import { orAllBut } from "./AllBut.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { CustomerId, DisputeId, InvoiceId } from "./Ids.ts";
import { GatewayName } from "./Modules.ts";
import { Money } from "./Money.ts";
import { ordering } from "./Page.ts";
import { CustomerName, InvoiceName } from "./Reference.ts";
import { Notes, OptionalLine } from "./Text.ts";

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

/** What a file shows the bank. It reads one of each. */
export const EvidenceKind = Schema.Literals([
  /** That the payer was told of the payment. */
  "receipt",
  /** What they have written, or were told. */
  "communication",
  /** A contract or an order with their signature. */
  "contract",
  /** That they got what they have paid for. */
  "service",
  "cancellation",
  "refund",
  "other",
]);
export type EvidenceKind = typeof EvidenceKind.Type;

/** What a bank asks for whatever the dispute is about. The rest is sent if there is something to say. */
export const neededEvidence = [
  "productDescription",
  "serviceDate",
  "accessActivityLog",
  "customerName",
  "cancellationPolicyDisclosure",
  "refundPolicyDisclosure",
] as const satisfies ReadonlyArray<keyof Evidence>;

/** What is still missing before the evidence can go to the bank. */
export const missingIn = (evidence: Evidence): ReadonlyArray<(typeof neededEvidence)[number]> =>
  Array.filter(neededEvidence, (key) => String.isEmpty(String.trim(evidence[key])));

/**
 * What staff answer: the evidence, and whether it goes to the bank now, after which it can change no more. The bank reads
 * it only once, so nothing that it asks for may be missing then.
 */
export const Answer = Schema.Struct({ evidence: Evidence, submit: Schema.Boolean }).check(
  Schema.makeFilter(
    ({ evidence, submit }) => {
      const [first] = submit ? missingIn(evidence) : [];
      return first === undefined || { path: ["evidence", first], issue: new SchemaIssue.MissingKey(undefined) };
    },
    { expected: "evidence for all that the bank asks for", problem: { _tag: "Missing" } },
  ),
);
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
  /** What the provider keeps for it, if it does and tells of it. */
  fee: Schema.NullOr(Money),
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

/**
 * By the moment until which staff can answer. What they cannot answer any more comes after that: first what the bank
 * still decides about, and then what is over, the newest before the others.
 */
export const DisputeOrder = ordering({
  traits: { dueBy: "number" },
  usual: { by: "dueBy", isDescending: false },
});

/** Which disputes are meant. */
export const DisputeSelection = Schema.Struct({
  /** Part of what the provider calls it, of the number of an invoice, or of what the customer is called. */
  search: Schema.optionalKey(OptionalLine),
  state: Schema.optionalKey(orAllBut(DisputeState)),
  /** Only those with this reason. */
  cause: Schema.optionalKey(orAllBut(DisputeCause)),
  /** Only those at this payment provider. */
  gateway: Schema.optionalKey(orAllBut(GatewayName)),
  /** The days on which they were opened, both included. */
  from: Schema.optionalKey(CalendarDate),
  until: Schema.optionalKey(CalendarDate),
  customerId: Schema.optionalKey(CustomerId),
  invoiceId: Schema.optionalKey(InvoiceId),
});
export type DisputeSelection = typeof DisputeSelection.Type;

export const DisputeFilter = Schema.Struct({ ...DisputeSelection.fields, ...DisputeOrder.fields });
export type DisputeFilter = typeof DisputeFilter.Type;

export const DisputeCountsFilter = Schema.Struct(Struct.pick(DisputeSelection.fields, ["customerId", "invoiceId"]));
export type DisputeCountsFilter = typeof DisputeCountsFilter.Type;

/** How many disputes there are at all, and how many in each state. */
export const DisputeCounts = Schema.Struct({
  all: Schema.Int,
  answer: Schema.Int,
  waits: Schema.Int,
  won: Schema.Int,
  lost: Schema.Int,
});
export type DisputeCounts = typeof DisputeCounts.Type;
