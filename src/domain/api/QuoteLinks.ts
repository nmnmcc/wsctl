/** What somebody does with a quote who has no account, but the link from its mail. */
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { NotFound, Refused, TooMany } from "../Errors.ts";
import { QuoteId } from "../Ids.ts";
import { QuoteKey, SharedQuote, StrangerAcceptance } from "../QuoteLinks.ts";
import { QuoteMessageInput } from "../Quotes.ts";
import { InvoiceName } from "../Reference.ts";
import { Stranger } from "../Store.ts";
import { VisitorAccess } from "./Access.ts";

const params = { id: QuoteId, token: QuoteKey };
const error = [Refused, NotFound];
const limited = [...error, TooMany];

/**
 * Quotes for people who have no account. The mail of such a quote has a link, and whoever has that gets to this quote
 * and to nothing else.
 */
export class QuoteLinksApi extends HttpApiGroup.make("quoteLinks")
  .add(
    /** The quote of a link. One that is no longer good, or never was, is over. */
    HttpApiEndpoint.get("view", "/quote-links/:id/:token", { params, success: SharedQuote, error }),
    /** Works out the quote of a link for somebody who is at another address, or has another tax number, than it says. */
    HttpApiEndpoint.post("price", "/quote-links/:id/:token/prices", {
      params,
      payload: Stranger,
      success: SharedQuote,
      error,
    }),
    /** Says that somebody has opened the quote, which its staff see. */
    HttpApiEndpoint.post("open", "/quote-links/:id/:token/openings", { params, error }),
    /**
     * Accepts the quote as it was read and makes an account for whoever does so, all of it or nothing. Signs them in, and
     * answers the invoice that is due now.
     */
    HttpApiEndpoint.post("accept", "/quote-links/:id/:token/acceptance", {
      params,
      payload: StrangerAcceptance,
      success: InvoiceName,
      error: limited,
    }),
    /** Declines the quote. */
    HttpApiEndpoint.post("decline", "/quote-links/:id/:token/refusal", { params, error }),
    /** Writes to the operator about the quote. The answer comes as a mail. */
    HttpApiEndpoint.post("write", "/quote-links/:id/:token/messages", {
      params,
      payload: QuoteMessageInput,
      error: limited,
    }),
    /** Asks for the same offer once more, after its last day or after it was declined. */
    HttpApiEndpoint.post("askAgain", "/quote-links/:id/:token/renewal", { params, error }),
    /** The quote as PDF. */
    HttpApiEndpoint.get("document", "/quote-links/:id/:token/document", {
      params,
      success: HttpApiSchema.StreamUint8Array({ contentType: "application/pdf" }),
      error,
    }),
  )
  .middleware(VisitorAccess) {}
