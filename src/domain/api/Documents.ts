/** Invoices, what corrects them, and quotes as files to keep or to print. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { InvoicesFigures, InvoicesInFile, MonthlyInvoices, OwnInvoicesInFile, SharedInvoices } from "../Documents.ts";
import { Syntax } from "../Electronic.ts";
import { NotFound, Refused, TooMany } from "../Errors.ts";
import { ClearanceId, CorrectionId, InvoiceId, PayoutId, QuoteId, TransactionId } from "../Ids.ts";
import {
  AreaOfStaff,
  CustomerAccess,
  CustomerIdentity,
  NeedsOfCustomer,
  NeedsOfStaff,
  StaffAccess,
  StaffIdentity,
  TakesAway,
  VisitorAccess,
} from "./Access.ts";

const error = [Refused, NotFound];
const success = HttpApiSchema.StreamUint8Array({ contentType: "application/pdf" });
/** What the file is, its own header says. */
const anyFile = HttpApiSchema.StreamUint8Array({ contentType: "application/octet-stream" });

/** The invoice as PDF. */
const ofInvoice = HttpApiEndpoint.get("invoice", "/invoices/:id/document", {
  params: { id: InvoiceId },
  success,
  error,
});
/** The credit note or debit note as PDF. */
const ofCorrection = HttpApiEndpoint.get("correction", "/corrections/:id/document", {
  params: { id: CorrectionId },
  success,
  error,
});
/** The quote as PDF. */
const ofQuote = HttpApiEndpoint.get("quote", "/quotes/:id/document", { params: { id: QuoteId }, success, error });

/** The invoice about a payout of commission as PDF, which was written in the place of the affiliate. Only some get one. */
const ofPayout = HttpApiEndpoint.get("selfBilling", "/commission-payouts/:id/document", {
  params: { id: PayoutId },
  success,
  error,
});

/** The e-invoice of an invoice or of what corrects it, which those of accounts that receive e-invoices have. */
const xml = HttpApiSchema.StreamUint8Array({ contentType: "application/xml" });
/** The invoice as XML that accounting programs read, in the syntax that is asked for. */
const electronicOfInvoice = HttpApiEndpoint.get("invoiceXml", "/invoices/:id/einvoice/:syntax", {
  params: { id: InvoiceId, syntax: Syntax },
  success: xml,
  error,
});
/** The credit note or debit note as XML that accounting programs read, in the syntax that is asked for. */
const electronicOfCorrection = HttpApiEndpoint.get("correctionXml", "/corrections/:id/einvoice/:syntax", {
  params: { id: CorrectionId, syntax: Syntax },
  success: xml,
  error,
});

/** Invoices, what corrects them, and quotes of the account as files to keep or to print. */
export class DocumentsApi extends HttpApiGroup.make("documents")
  .add(
    ofInvoice.annotate(NeedsOfCustomer, "billing"),
    /** Several invoices in one PDF. */
    HttpApiEndpoint.get("invoices", "/documents/invoices", { query: OwnInvoicesInFile, success, error }).annotate(
      NeedsOfCustomer,
      "billing",
    ),
    ofCorrection.annotate(NeedsOfCustomer, "billing"),
    electronicOfInvoice.annotate(NeedsOfCustomer, "billing"),
    electronicOfCorrection.annotate(NeedsOfCustomer, "billing"),
    ofQuote.annotate(NeedsOfCustomer, "quotes"),
    ofPayout.annotate(NeedsOfCustomer, "affiliate"),
    /** The receipt for a payment of the account as PDF, or for the part that one invoice got of it. What was paid back has none. */
    HttpApiEndpoint.get("receipt", "/payments/:id/receipt", {
      params: { id: TransactionId },
      query: { invoice: Schema.optionalKey(InvoiceId) },
      success,
      error,
    }).annotate(NeedsOfCustomer, "billing"),
  )
  .middleware(CustomerAccess)
  .middleware(CustomerIdentity) {}

const link = { token: Schema.Redacted(Schema.String.check(Schema.isMaxLength(200))) };

/** The invoices of a month for somebody without an account, such as a tax adviser, who has got a link to them. */
export class SharedInvoicesApi extends HttpApiGroup.make("sharedInvoices")
  .add(
    /** Which invoices the file has. A link that is no longer good, or never was, is over. */
    HttpApiEndpoint.get("view", "/invoice-files/:token", { params: link, success: SharedInvoices, error }),
    /** The file itself. */
    HttpApiEndpoint.get("file", "/invoice-files/:token/file", {
      params: link,
      success: anyFile,
      error: [...error, TooMany],
    }),
  )
  .middleware(VisitorAccess) {}

/** Invoices, what corrects them, quotes and receipts of all customers as files to keep or to print. */
export class StaffDocumentsApi extends HttpApiGroup.make("staffDocuments")
  .add(
    ofInvoice,
    ofCorrection,
    electronicOfInvoice,
    electronicOfCorrection,
    ofQuote,
    ofPayout,
    /** What was written for a national system for invoices about a document, as it was sent there. */
    HttpApiEndpoint.get("clearance", "/clearances/:id/file", { params: { id: ClearanceId }, success, error }),
    /** The receipt for a payment that has arrived, as PDF. What was paid to the customer, or taken out of the books, has none. */
    HttpApiEndpoint.get("receipt", "/transactions/:id/receipt", { params: { id: TransactionId }, success, error }),
    /** Many invoices in one file: a PDF, a ZIP with a file for each, or a table as CSV. */
    HttpApiEndpoint.get("invoices", "/documents/invoices", { query: InvoicesInFile, success: anyFile, error }).annotate(
      TakesAway,
      "invoices",
    ),
    /** How many documents that would be, and about how large the file would be in each form. */
    HttpApiEndpoint.get("invoicesInFile", "/documents/invoices/figures", {
      query: InvoicesInFile,
      success: InvoicesFigures,
      error,
    }),
    /** The invoices that go out by themselves each month, or nothing if none do. */
    HttpApiEndpoint.get("monthlyInvoices", "/documents/invoices/monthly", {
      success: Schema.NullOr(MonthlyInvoices),
      error,
    }),
    /**
     * Has the invoices of the month before go out on the first day of each month, as a link to a file. Without a
     * payload, none do any more.
     */
    HttpApiEndpoint.put("setMonthlyInvoices", "/documents/invoices/monthly", {
      payload: Schema.Struct({ monthly: Schema.NullOr(MonthlyInvoices) }),
      error,
    }).annotate(NeedsOfStaff, "billing.change"),
  )
  .annotate(AreaOfStaff, "billing")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
