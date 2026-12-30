/** What became of a mail to many at each of its readers. */
import { Schema, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { Reaction, ReceiptState } from "./Campaigns.ts";
import { CustomerId, EmailLogId, TicketId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { inParts } from "./Page.ts";
import { CustomerName, OrderName } from "./Reference.ts";
import { TicketNumber } from "./Support.ts";

/** The ticket in which somebody has answered a mail to many, and when. */
export const TicketAnswer = Schema.Struct({
  id: TicketId,
  number: TicketNumber,
  at: Schema.DateTimeUtc,
});
export type TicketAnswer = typeof TicketAnswer.Type;

/** So many days after news it counts as a consequence that somebody wants none any more. */
export const endsWithin = 14;

/** A customer whom a campaign is for, and what became of it. */
export const Receipt = Schema.Struct({
  id: CustomerId,
  customer: CustomerName,
  state: ReceiptState,
  /** The language that they read. */
  language: Language,
  /** The portion with which the mail went out, and when. */
  portion: Schema.NullOr(Schema.Int),
  at: Schema.NullOr(Schema.DateTimeUtc),
  /** What the mail server said, and the mail in the log. */
  error: Schema.NullOr(Schema.String),
  mailId: Schema.NullOr(EmailLogId),
  answer: Schema.NullOr(TicketAnswer),
  /** Their first order with the code of the promotion that it tells of. Only for staff who may see orders. */
  order: Schema.NullOr(Schema.Struct({ ...OrderName.fields, on: CalendarDate })),
  /** When they have ended the news, if that was soon after these. */
  endedNewsAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type Receipt = typeof Receipt.Type;

/** Only those of whom something is true. */
export const ReceiptFilter = Schema.Struct({
  ...inParts(CustomerId),
  state: Schema.optionalKey(ReceiptState),
  only: Schema.optionalKey(Reaction),
});
export type ReceiptFilter = typeof ReceiptFilter.Type;

/** The same for all of them at once. */
export const ReceiptSelection = Schema.Struct(Struct.omit(ReceiptFilter.fields, ["before", "limit"]));
export type ReceiptSelection = typeof ReceiptSelection.Type;
