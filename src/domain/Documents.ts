/** How documents are printed, and which of them stand in one file. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { CustomerId, InvoiceId } from "./Ids.ts";
import { GatewayName } from "./Modules.ts";
import { expects } from "./Problem.ts";
import { some } from "./Several.ts";
import { Span } from "./Spans.ts";
import { Email, Line } from "./Text.ts";
import { InvoiceStatus } from "./Vocabulary.ts";

/** The format of the paper, or the one that is usual where the reader is. */
export const PaperChoice = Schema.Literals(["reader", "A4", "Letter"]);
export type PaperChoice = typeof PaperChoice.Type;

/** What the name of a file can have in it. */
export const fileNameParts = ["title", "number", "date", "company"] as const;

/** Without its number, a document would have the name of another one. */
export const FileNamePattern = Line.check(
  Schema.isPattern(/^(?=.*\{\{number\}\})(?:[^{}]|\{\{(?:title|number|date|company)\}\})+$/, expects("document_name")),
);

/** The first page of a document as a picture. Lengths are in points, from the upper left corner. */
export const PagePicture = Schema.Struct({
  width: Schema.Finite,
  height: Schema.Finite,
  /** Where the logo is, if there is one. */
  logo: Schema.NullOr(
    Schema.Struct({
      x: Schema.Finite,
      y: Schema.Finite,
      width: Schema.Finite,
      height: Schema.Finite,
    }),
  ),
  /** Everything else, as outlines in the notation of SVG that are filled, and drawn around as thick as `stroke` says. */
  marks: Schema.Array(
    Schema.Struct({ color: Schema.String, stroke: Schema.NullOr(Schema.Finite), outlines: Schema.String }),
  ),
});
export type PagePicture = typeof PagePicture.Type;

/**
 * How many invoices are put into one file: all of them in one PDF, an archive with a PDF for each, an archive with the
 * e-invoice of each that has one, or a table.
 */
export const InvoiceFormat = Schema.Literals(["pdf", "pdfs", "electronic", "csv"]);
export type InvoiceFormat = typeof InvoiceFormat.Type;

/** How many documents one file can have. A single PDF is made as a whole, before the first of it is sent. */
export const mostInFile: Readonly<Record<InvoiceFormat, number>> = {
  pdf: 500,
  pdfs: 10_000,
  electronic: 10_000,
  csv: 10_000,
};

/** The invoices that a customer has chosen for one file. */
export const OwnInvoicesInFile = Schema.Struct({ invoices: some(InvoiceId) });
export type OwnInvoicesInFile = typeof OwnInvoicesInFile.Type;

/** Which invoices are in one file, and in which form. What has no number yet is not among them, and no pro forma invoice. */
export const InvoicesInFile = Schema.Struct({
  /** Only these, if they are chosen one by one. */
  invoices: Schema.optionalKey(some(InvoiceId)),
  from: Schema.optionalKey(CalendarDate),
  until: Schema.optionalKey(CalendarDate),
  customerId: Schema.optionalKey(CustomerId),
  /** The way in which they were paid, or in which the customer wants to pay. */
  gateway: Schema.optionalKey(GatewayName),
  status: Schema.optionalKey(InvoiceStatus),
  /** Whether the credit notes and debit notes of these days are among them. */
  corrections: Schema.optionalKey(Schema.Literal("yes")),
  /** One PDF if nothing is said. */
  format: Schema.optionalKey(InvoiceFormat),
});
export type InvoicesInFile = typeof InvoicesInFile.Type;

/** How many documents such a file has. */
export const InvoicesFigures = Schema.Struct({
  /** One more than any file can have if there are too many. */
  documents: Schema.Int,
  /** How many of them have an e-invoice. */
  electronic: Schema.Int,
  /** About how many bytes the file has in each form. */
  bytes: Schema.Record(InvoiceFormat, Schema.Int),
});
export type InvoicesFigures = typeof InvoicesFigures.Type;

/** Which invoices go out again and again, and in which form. The days follow from the day on which they do. */
export const InvoiceSelection = Schema.Struct({
  customerId: Schema.NullOr(CustomerId),
  gateway: Schema.NullOr(GatewayName),
  status: Schema.NullOr(InvoiceStatus),
  corrections: Schema.Boolean,
  format: InvoiceFormat,
});
export type InvoiceSelection = typeof InvoiceSelection.Type;

/** Those of a selection that were issued on some days. */
export const issuedIn = (
  { corrections, customerId, format, gateway, status }: InvoiceSelection,
  { from, until }: Span,
): InvoicesInFile => ({
  from,
  until,
  format,
  ...(customerId === null ? {} : { customerId }),
  ...(gateway === null ? {} : { gateway }),
  ...(status === null ? {} : { status }),
  ...(corrections ? { corrections: "yes" } : {}),
});

/** For so many days a link to such a file is good. Whoever files the invoices may be on holiday. */
export const daysOfLink = 60;

/** So many addresses get the invoices of each month. */
export const mostReaders = 20;

/** The invoices of the month before, which go out by themselves on the first day of each month, and to whom. */
export const MonthlyInvoices = Schema.Struct({
  invoices: InvoiceSelection,
  /** The addresses that get a link to the file. */
  recipients: Schema.Array(Email).check(Schema.isMinLength(1), Schema.isMaxLength(mostReaders), Schema.isUnique()),
});
export type MonthlyInvoices = typeof MonthlyInvoices.Type;

/** What somebody finds who has a link to a file of invoices. */
export const SharedInvoices = Schema.TaggedUnion({
  /** The link is no longer good, or never was. */
  Over: {},
  Open: {
    ...Span.fields,
    format: InvoiceFormat,
    /** How many documents are in it. */
    documents: Schema.Int,
    /** How many come into it later, as a national system for invoices is still to take them. */
    awaited: Schema.Int,
    /** The last day on which the link is good. */
    goodUntil: CalendarDate,
  },
});
export type SharedInvoices = typeof SharedInvoices.Type;
