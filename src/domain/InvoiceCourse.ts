/** What was done about an invoice, what comes next, and how it is paid, for the page that staff have of it. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { InvoiceWay, StaffFailedPayment } from "./Invoices.ts";
import { Money } from "./Money.ts";
import { Pursuit } from "./Pursuit.ts";
import { InvoiceName } from "./Reference.ts";

export const InvoiceCourse = Schema.Struct({
  /** How it is to be paid. Nothing once it is paid, or if its customer pays as they like. */
  way: Schema.NullOr(InvoiceWay),
  /** When somebody of the account last looked at it on its page before it was paid. A file or a mail tells nothing of that. */
  openedOn: Schema.NullOr(CalendarDate),
  /** The last reminder and the last overdue notice that went out, each with its day. */
  mails: Schema.Array(Schema.Struct({ step: Schema.Literals(["reminder", "notice"]), on: CalendarDate })),
  /** What was tried in vain to get it paid, the latest first. */
  failures: Schema.Array(StaffFailedPayment),
  /** What is at the bank, was not matched yet, and is probably from its customer, as long as it is not paid. */
  unmatched: Schema.NullOr(Money),
  /** What else the customer has not paid as long as it is not paid, and how much is left of each. The first that are due. */
  others: Schema.Array(Schema.Struct({ ...InvoiceName.fields, balance: Money })),
  /** What comes next if nobody pays it. Of what comes several times it is the first. */
  next: Schema.Array(Pursuit),
});
export type InvoiceCourse = typeof InvoiceCourse.Type;
