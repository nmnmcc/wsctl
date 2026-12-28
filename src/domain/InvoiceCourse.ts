/** What was done about an invoice, what comes next, and how it is paid, for the page that staff have of it. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { FailedPayment, InvoiceWay } from "./Invoices.ts";
import { Pursuit } from "./Pursuit.ts";

export const InvoiceCourse = Schema.Struct({
  /** How it is to be paid. Nothing once it is paid, or if its customer pays as they like. */
  way: Schema.NullOr(InvoiceWay),
  /** The last reminder and the last overdue notice that went out, each with its day. */
  mails: Schema.Array(Schema.Struct({ step: Schema.Literals(["reminder", "notice"]), on: CalendarDate })),
  /** What was tried in vain to get it paid, the latest first. */
  failures: Schema.Array(FailedPayment),
  /** What comes next if nobody pays it. Of what comes several times it is the first. */
  next: Schema.Array(Pursuit),
});
export type InvoiceCourse = typeof InvoiceCourse.Type;
