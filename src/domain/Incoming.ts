/** The mails that people have sent to the departments, and what became of them. */
import { Schema } from "effect";

import { AdminId, CustomerId, DepartmentId, EmailLogId, IncomingMailId, TicketId, TicketReplyId } from "./Ids.ts";
import { CustomerName } from "./Reference.ts";
import { TicketNumber } from "./Support.ts";
import { Email } from "./Text.ts";
import { IgnoredMail, MailOutcome, Priority, RefusedMail } from "./Vocabulary.ts";

/** Why nobody gets to read a mail. */
export const UnfiledMail = Schema.Literals([...IgnoredMail.literals, ...RefusedMail.literals]);
export type UnfiledMail = typeof UnfiledMail.Type;

/** What the mail server of the operator says of one proof of a sender: `none` if it did not look, or could not tell. */
export const Finding = Schema.Literals(["pass", "fail", "none"]);
export type Finding = typeof Finding.Type;

export const Findings = Schema.Struct({ spf: Finding, dkim: Finding, dmarc: Finding });
export type Findings = typeof Findings.Type;

/** Someone whose mail waits in a ticket, and what is known of them, for whoever decides whether to let it in. */
export const Stranger = Schema.Struct({
  /** The mail in the log. */
  id: IncomingMailId,
  /** The message in the ticket. */
  replyId: TicketReplyId,
  sender: Email,
  /** Is missing if the mail server notes nothing about senders. */
  findings: Schema.NullOr(Findings),
  /** How many mails the log has from the same address from before, as far as whoever asks may read them. */
  earlier: Schema.Int,
  /** The accounts in which the address stands. */
  accounts: Schema.Array(CustomerName),
});
export type Stranger = typeof Stranger.Type;

export const IncomingEntry = Schema.Struct({
  id: IncomingMailId,
  /** Is missing if the mail does not say who sent it. */
  sender: Schema.NullOr(Email),
  senderName: Schema.String,
  /** Where it was delivered to, as far as it says. */
  recipient: Schema.NullOr(Email),
  subject: Schema.String,
  outcome: MailOutcome,
  reason: Schema.NullOr(UnfiledMail),
  /** Whose ticket it is in, or would have been. */
  customer: Schema.NullOr(CustomerName),
  /** Where it is, or would have been. */
  ticket: Schema.NullOr(Schema.Struct({ id: TicketId, number: TicketNumber })),
  createdAt: Schema.DateTimeUtc,
});
export type IncomingEntry = typeof IncomingEntry.Type;

export const IncomingView = Schema.Struct({
  ...IncomingEntry.fields,
  /** What the mail server of the operator has found out about its sender, if it notes anything. */
  findings: Schema.NullOr(Findings),
  /** Its whole text, with what is left out in a ticket. */
  message: Schema.String,
  /** The words or the address that were looked for, if they were in it. */
  filter: Schema.NullOr(Schema.String),
  /** The mail of wsctl that it answers, if the log still has it for whoever reads this. */
  answers: Schema.NullOr(Schema.Struct({ id: EmailLogId, subject: Schema.String })),
  /**
   * The names of the files that came with it and were not kept: all of them if nobody got to read the mail, and otherwise
   * those that are too large, too many or of a type that is not accepted.
   */
  leftOut: Schema.Array(Schema.String),
  /** The accounts in which the address of its sender stands, as long as no ticket has the mail. */
  accounts: Schema.Array(CustomerName),
});
export type IncomingView = typeof IncomingView.Type;

/** The ticket that staff make of a mail that nobody got to read. */
export const TicketFromMail = Schema.Struct({
  asker: Schema.TaggedUnion({
    /** The sender, who has no account. */
    Guest: {},
    Customer: {
      id: CustomerId,
      /** Whether the sender becomes a contact of the account, unless they are in it already. */
      keepsSender: Schema.Boolean,
    },
  }),
  departmentId: DepartmentId,
  assigneeId: Schema.NullOr(AdminId),
  priority: Priority,
});
export type TicketFromMail = typeof TicketFromMail.Type;
