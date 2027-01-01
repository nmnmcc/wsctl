/**
 * What a program for accounting has got of the documents of customers and of their payments. Each is submitted once to each
 * program that is in use when it is issued or paid, and earlier ones when staff ask for that.
 */
import { Schema } from "effect";

import { Amount } from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { InvoiceId, TaxRecordId } from "./Ids.ts";
import { ModuleName } from "./Modules.ts";
import { Money } from "./Money.ts";
import { CustomerName } from "./Reference.ts";
import { WebAddress } from "./Text.ts";
import { BillKind } from "./Vocabulary.ts";

/** Whether a document still waits for its turn, is in the books, or was not taken. */
export const SubmissionState = Schema.Literals(["waiting", "entered", "failed"]);
export type SubmissionState = typeof SubmissionState.Type;

/** So many documents are named at a program, the latest first. */
export const mostSubmitted = 10;

/**
 * What a program for accounting, a service for sales taxes or a national system for invoices has got, for those who may see
 * invoices.
 */
export const SubmittedDocuments = Schema.Struct({
  /** How many documents wait for their turn. */
  waiting: Schema.Int,
  /** How many it did not take. The failed jobs say why, or the invoices in the case of a national system. */
  failed: Schema.Int,
  /** How many came into the books since the month began. */
  entered: Schema.Int,
  /** The documents that it got or did not take. */
  latest: Schema.Array(
    Schema.Struct({
      invoiceId: InvoiceId,
      kind: BillKind,
      number: Schema.String,
      /** What the document got of a payment, if it is about that and not about the document itself. It is negative for what went back. */
      payment: Schema.NullOr(Money),
      customer: CustomerName,
      state: SubmissionState,
      /** Where people find it in the program, if that is known. */
      address: Schema.NullOr(WebAddress),
      /** When it came into the books, or was given up. */
      settledAt: Schema.DateTimeUtc,
    }),
  ),
});
export type SubmittedDocuments = typeof SubmittedDocuments.Type;

/** From which day on a program is to get the documents that it lacks. */
export const EarlierDocuments = Schema.Struct({ since: CalendarDate });
export type EarlierDocuments = typeof EarlierDocuments.Type;

/** What a service for sales taxes is told of a document, or of the part of a credit note that is about one other document. */
export const TaxRecordView = Schema.Struct({
  id: TaxRecordId,
  service: ModuleName,
  kind: BillKind,
  /** By what the service knows it. */
  number: Schema.String,
  state: SubmissionState,
  /** The day to whose tax return it belongs. */
  countsOn: CalendarDate,
  /** The tax that is on the document. */
  charged: Amount,
  /** The tax by the account of the service, once it knows of the document. It can differ by a rounding. */
  tax: Schema.NullOr(Amount),
});
export type TaxRecordView = typeof TaxRecordView.Type;
