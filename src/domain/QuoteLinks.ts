/** Links with which somebody who has no account reads and answers a quote. */
import { Schema, Struct } from "effect";

import { FirstAccount, located } from "./Accounts.ts";
import { OwnQuoteAcceptance, Prospect, QuoteView } from "./Quotes.ts";
import { LinkSecret } from "./SecretAddress.ts";

/** What lets whoever has the link get at the quote. */
export const QuoteKey = Schema.Redacted(LinkSecret);

/** What somebody finds who has a link to a quote. */
export const SharedQuote = Schema.TaggedUnion({
  /** The quote, whether or not it can still be accepted. */
  Found: {
    quote: QuoteView,
    /** What the operator knows of whom it is for, with which the form of a new account begins. */
    reader: Prospect,
  },
  /** It belongs to an account by now, whose people read it there. */
  Taken: {},
  /** The link is no longer good, or never was. */
  Over: {},
});
export type SharedQuote = typeof SharedQuote.Type;

/**
 * How somebody without an account accepts a quote, with which their account is made. That has the currency of the quote.
 * They choose no password: until they set one up, they sign in with a code from a mail.
 */
export const StrangerAcceptance = Schema.Struct({
  account: located(Schema.Struct(Struct.omit(FirstAccount.to.fields, ["currency"]))),
  acceptance: OwnQuoteAcceptance,
});
export type StrangerAcceptance = typeof StrangerAcceptance.Type;
