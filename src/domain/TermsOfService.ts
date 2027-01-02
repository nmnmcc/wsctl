/** Which terms of service somebody has accepted, in exactly the words that they have read. */
import { Schema } from "effect";

import { Language } from "./Language.ts";

/** What says which terms somebody has read. Whoever accepts them sends it back as it came. */
export const TermsMark = Schema.Struct({
  /** The version since which they say what they do in this language, or their address if they are elsewhere. */
  version: Schema.String.check(Schema.isMaxLength(2_000)),
  /** The language that they were read in. */
  language: Language,
});
export type TermsMark = typeof TermsMark.Type;

/** The terms that hold now, for somebody who reads them. */
export const TermsView = Schema.Struct({
  /** Where they are. */
  url: Schema.String,
  ...TermsMark.fields,
});
export type TermsView = typeof TermsView.Type;

/** The rules of the operator for a reader. */
export const RulesView = Schema.Struct({
  /** What whoever orders or becomes a customer accepts. */
  terms: Schema.NullOr(TermsView),
  /** Where it is said what is done with their data. */
  privacyUrl: Schema.NullOr(Schema.String),
});
export type RulesView = typeof RulesView.Type;

/**
 * The terms that whoever orders or becomes a customer accepts with it. It has to be there if the operator has terms, and
 * is refused if they are others by now.
 */
export const AcceptingTerms = { acceptedTerms: Schema.optionalKey(TermsMark) };

/** What a customer has accepted. */
export const AcceptedTerms = Schema.Struct({
  acceptedAt: Schema.DateTimeUtc,
  /** Where exactly these are still read, in the language of then. Terms that were elsewhere may be others by now. */
  url: Schema.String,
  language: Language,
  /** When the version was published. Null for terms that were elsewhere. */
  publishedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type AcceptedTerms = typeof AcceptedTerms.Type;
