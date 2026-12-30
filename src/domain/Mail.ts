/** What people see of the mails that were sent. */
import { Schema } from "effect";

import { Year } from "./CalendarDate.ts";
import { EmailLogId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { OwnMatter } from "./OwnMatter.ts";
import { inParts } from "./Page.ts";
import { Email, OptionalLine } from "./Text.ts";
import { OwnMailKind } from "./Vocabulary.ts";

export const mailFields = { id: EmailLogId, subject: Schema.String, createdAt: Schema.DateTimeUtc };

/**
 * A mail in the list of those that somebody finds in an account. One to people of the account stands there once, whoever
 * of them got it. One about how somebody signs in is there for that person only.
 */
export const MailEntry = Schema.Struct({
  ...mailFields,
  recipients: Schema.Array(Email),
  kind: OwnMailKind,
  /** The thing that it is about, if it is about one that the account has and that whoever reads may see. */
  about: Schema.NullOr(OwnMatter),
});
export type MailEntry = typeof MailEntry.Type;

export const MailFilter = Schema.Struct({
  /** Part of a subject or of an address. */
  search: Schema.optionalKey(OptionalLine),
  kind: Schema.optionalKey(OwnMailKind),
  year: Schema.optionalKey(Year),
  recipient: Schema.optionalKey(Email),
  ...inParts(EmailLogId),
});
export type MailFilter = typeof MailFilter.Type;

/** What there is to choose from among the mails of an account. */
export const MailSummary = Schema.Struct({
  kinds: Schema.Array(Schema.Struct({ kind: OwnMailKind, mails: Schema.Int })),
  /** The years in which mails were sent, the latest first. */
  years: Schema.Array(Year),
  recipients: Schema.Array(Email),
  /** How many files the account has that its people see. */
  files: Schema.Int,
});
export type MailSummary = typeof MailSummary.Type;

export const mailContent = {
  language: Language,
  /** Without what is secret in it, such as a password. */
  body: Schema.String,
};

export const MailView = Schema.Struct({
  ...MailEntry.fields,
  ...mailContent,
  /** Whether it can be sent again. One that lets its reader in, or that is about how they sign in, cannot. */
  isRepeatable: Schema.Boolean,
});
export type MailView = typeof MailView.Type;
