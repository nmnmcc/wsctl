/**
 * What a program for accounting has got of the documents of customers. Each document is submitted once to each program that
 * is in use when it is issued, and earlier ones when staff ask for that.
 */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { InvoiceId, SubmissionId } from "./Ids.ts";
import { CustomerName } from "./Reference.ts";
import { WebAddress } from "./Text.ts";
import { BillKind } from "./Vocabulary.ts";

/** Whether a document still waits for its turn, is in the books, or was not taken. */
export const SubmissionState = Schema.Literals(["waiting", "entered", "failed"]);
export type SubmissionState = typeof SubmissionState.Type;

/** So many documents are named at a program, the latest first. */
export const mostSubmitted = 10;

/** What a program has got, for those who may see invoices. */
export const SubmittedDocuments = Schema.Struct({
  /** How many documents wait for their turn. */
  waiting: Schema.Int,
  /** How many it did not take. The failed jobs say why. */
  failed: Schema.Int,
  /** How many came into the books since the month began. */
  entered: Schema.Int,
  /** The documents that it got or did not take. */
  latest: Schema.Array(
    Schema.Struct({
      id: SubmissionId,
      invoiceId: InvoiceId,
      kind: BillKind,
      number: Schema.String,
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
