/** Quotes, for the staff who write them. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Forbidden, NotFound, Refused, TooMany } from "../Errors.ts";
import { InvoiceId, QuoteFileId, QuoteId } from "../Ids.ts";
import { Page } from "../Page.ts";
import {
  QuoteAcceptance,
  QuoteCounts,
  QuoteCountsFilter,
  QuotedChange,
  QuoteDelivery,
  QuoteInput,
  QuoteMessageInput,
  QuoteNote,
  QuoteSelection,
  QuoteSetback,
  StaffQuoteEntry,
  StaffQuoteFilter,
  StaffQuoteView,
} from "../Quotes.ts";
import { Colleague } from "../Support.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity, TakesAway } from "./Access.ts";
import { Download } from "./Files.ts";

const error = [Refused, NotFound];
const params = { id: QuoteId };

export class StaffQuotesApi extends HttpApiGroup.make("staffQuotes")
  .add(
    /** The quotes, the newest first. */
    HttpApiEndpoint.get("list", "/quotes", { query: StaffQuoteFilter, success: Page(StaffQuoteEntry), error }),
    /** How many quotes match in each part of the list. */
    HttpApiEndpoint.get("counts", "/quote-counts", { query: QuoteCountsFilter, success: QuoteCounts, error }),
    /** Those of the staff who have sent quotes, by whom the list can be narrowed down. */
    HttpApiEndpoint.get("senders", "/quote-senders", { success: Schema.Array(Colleague), error }),
    /** All quotes that match, for a spreadsheet, in the language of whoever asks. */
    HttpApiEndpoint.get("file", "/quote-file", {
      query: QuoteSelection,
      success: HttpApiSchema.StreamUint8Array({ contentType: "text/csv" }),
      error,
    }).annotate(TakesAway, "quotes"),
    /** Writes a quote. The customer sees it when it is sent. */
    HttpApiEndpoint.post("add", "/quotes", { payload: QuoteInput, success: QuoteId, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /**
     * Writes a quote for another plan, term or other options of a service, with what is to be paid for that today. It is a
     * draft, and valid no longer than the service is paid for. Once it is accepted and paid, the service is changed.
     */
    HttpApiEndpoint.post("offerChange", "/quotes/changes", { payload: QuotedChange, success: QuoteId, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** A quote, with what staff have written about it. */
    HttpApiEndpoint.get("get", "/quotes/:id", { params, success: StaffQuoteView, error }),
    /** Changes a quote. One that was sent changes for its reader too, and has another version. */
    HttpApiEndpoint.put("edit", "/quotes/:id", { params, payload: QuoteInput, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Changes what staff keep about a quote for themselves, which is possible once it is accepted as well. */
    HttpApiEndpoint.put("note", "/quotes/:id/note", { params, payload: QuoteNote, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Deletes a quote. */
    HttpApiEndpoint.delete("remove", "/quotes/:id", { params, error }).annotate(NeedsOfStaff, "billing.delete"),
    /** Writes another quote like this one, which is a draft. */
    HttpApiEndpoint.post("duplicate", "/quotes/:id/copies", { params, success: QuoteId, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** Sends a quote to the customer, and changes it before that if you say so. */
    HttpApiEndpoint.post("send", "/quotes/:id/delivery", { params, payload: QuoteDelivery, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /**
     * Accepts a quote for its recipient, and answers the invoice that is due now. Whoever has no account gets one, with a link
     * by mail to choose a password, for which `customers.change` is needed too. What its lines sell is ordered.
     */
    HttpApiEndpoint.post("accept", "/quotes/:id/acceptance", {
      params,
      payload: QuoteAcceptance,
      success: InvoiceId,
      error: [...error, TooMany, Forbidden],
    }).annotate(NeedsOfStaff, "billing.change"),
    /** Answers the customer about a quote. What they have asked waits no longer then. */
    HttpApiEndpoint.post("answer", "/quotes/:id/messages", { params, payload: QuoteMessageInput, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
    /** A file that came with a message about a quote. */
    HttpApiEndpoint.get("download", "/quotes/:id/files/:fileId", {
      params: { ...params, fileId: QuoteFileId },
      success: Download,
      error,
    }),
    /** Sets a quote back, so that the customer cannot accept it any more until it is sent again. */
    HttpApiEndpoint.put("setBack", "/quotes/:id/stage", { params, payload: QuoteSetback, error }).annotate(
      NeedsOfStaff,
      "billing.change",
    ),
  )
  .annotate(AreaOfStaff, "billing")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
