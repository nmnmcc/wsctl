/** What staff see of the mails that were sent, or were to be. */
import { Schema } from "effect";

import { MailAccountId, MailId, TemplateId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { mailContent, mailFields } from "./Mail.ts";
import { MessageName } from "./Message.ts";
import { CustomerName } from "./Reference.ts";
import { Hit } from "./Search.ts";
import { Email } from "./Text.ts";

/** A mail to one of its readers in the log of the staff, which also has those that could not be sent. */
export const StaffMailEntry = Schema.Struct({
  ...mailFields,
  /** What was sent. It is the same for all who got it at once, each of whom has an entry. */
  mailId: MailId,
  recipient: Email,
  /** Whose account it is about. */
  customer: Schema.NullOr(CustomerName),
  message: MessageName,
  sentAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Why it is not sent. Without a reason the operator had stopped all mails. */
  error: Schema.NullOr(Schema.String),
  /** Why a mail server gave it back after it had been sent, so that nobody has it. */
  returned: Schema.NullOr(Schema.String),
});
export type StaffMailEntry = typeof StaffMailEntry.Type;

/** Whether a mail has left, and has not come back. One is withheld while the operator has stopped all mails. */
export const MailState = Schema.Literals(["sent", "returned", "failed", "withheld"]);
export type MailState = typeof MailState.Type;

export const mailStateOf = ({
  error,
  returned,
  sentAt,
}: Pick<StaffMailEntry, "error" | "returned" | "sentAt">): MailState =>
  returned !== null ? "returned" : sentAt !== null ? "sent" : error !== null ? "failed" : "withheld";

/** A file that went with a mail. */
export const MailFile = Schema.Struct({
  name: Schema.String,
  /** In bytes. */
  size: Schema.Int,
});
export type MailFile = typeof MailFile.Type;

/** What stands above a mail and goes along with it, without the ways that are for its reader alone. */
export const MailHead = Schema.Struct({
  /** Without an address, nothing was there that sends mails. */
  from: Schema.Struct({ name: Schema.String, address: Schema.NullOr(Email) }),
  to: Schema.Struct({ name: Schema.NullOr(Schema.String), address: Email }),
  copies: Schema.Array(Email),
  replyTo: Schema.NullOr(Email),
  /** By which programs know the mail, and the conversation that it belongs to. */
  id: Schema.String,
  references: Schema.Array(Schema.String),
  files: Schema.Array(MailFile),
});
export type MailHead = typeof MailHead.Type;

export const StaffMailView = Schema.Struct({
  ...StaffMailEntry.fields,
  ...mailContent,
  /** The same as its reader sees it, as a page in HTML. */
  html: Schema.String,
  /** The lines above it for mail servers and programs, such as `Subject: Welcome`, without what is for its reader alone. */
  headers: Schema.Array(Schema.String),
  /** What went with it. Each file can be loaded as long as the mail can go out once more, unless it is gone since. */
  files: Schema.Array(MailFile),
  returnedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** The template of the operator with which it was written, if that was not the one of its message. */
  template: Schema.NullOr(Schema.Struct({ id: TemplateId, name: Schema.String })),
  /** The mail account through which it left or was to leave, if it was one. */
  account: Schema.NullOr(Schema.Struct({ id: MailAccountId, address: Email })),
  /** The one thing that it is about, if there is one and you may see it. */
  about: Schema.NullOr(Hit),
  /**
   * The languages in which it can go out once more. There are none if it had a link or a code for one person alone, or
   * is not about an account.
   */
  languages: Schema.Array(Language),
});
export type StaffMailView = typeof StaffMailView.Type;
