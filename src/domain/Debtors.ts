/** Customers who are late with their payments, and how staff remind them. */
import { Schema, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { Consequences } from "./Consequences.ts";
import { CustomerId, TemplateId } from "./Ids.ts";
import { InvoiceContent } from "./InvoiceContents.ts";
import { InvoiceSumsFilter, InvoiceWay, StaffInvoiceEntry } from "./Invoices.ts";
import { Money } from "./Money.ts";
import { ordering } from "./Page.ts";
import { CustomerName } from "./Reference.ts";
import { Email } from "./Text.ts";

/** The latest mail about an invoice that its customer got. */
export const LastMail = Schema.Struct({
  what: Schema.Literals(["invoice", "reminder", "notice"]),
  on: CalendarDate,
});
export type LastMail = typeof LastMail.Type;

/** An overdue invoice, with what it is for and what its customer has heard of it. */
export const OverdueInvoice = Schema.Struct({
  ...StaffInvoiceEntry.fields,
  contents: Schema.Array(InvoiceContent),
  last: Schema.NullOr(LastMail),
});
export type OverdueInvoice = typeof OverdueInvoice.Type;

/** So many invoices of a customer are shown beside those of others. The list of invoices has all of them. */
export const mostOverdue = 20;

export const Debtor = Schema.Struct({
  customer: CustomerName,
  email: Email,
  /** What the customer is charged with for what has no way of its own, or else how they chose to pay the oldest of these. */
  way: Schema.NullOr(InvoiceWay),
  /** How many invoices are overdue, and what is to be paid for them. */
  count: Schema.Int,
  owed: Money,
  /** What is at the bank, was not matched yet, and is probably from the customer. */
  unmatched: Schema.NullOr(Money),
  /** Those that have been due for longest. */
  invoices: Schema.Array(OverdueInvoice),
});
export type Debtor = typeof Debtor.Type;

/** By the day since which they are late, or by how much they owe. Whoever has been late for longest comes first. */
export const DebtorOrder = ordering({
  traits: { dueOn: "number", balance: "number" },
  usual: { by: "dueOn", isDescending: false },
});

/** Whose invoices are shown. All of them are overdue. */
export const DebtorFilter = Schema.Struct({
  ...Struct.omit(InvoiceSumsFilter.fields, ["status"]),
  ...DebtorOrder.fields,
});
export type DebtorFilter = typeof DebtorFilter.Type;

/** A reminder that staff send. A customer gets one mail about all of their invoices that are chosen. */
export const Reminder = Schema.Struct({
  /** The day on which the customer wants to pay. Until it has passed they are left alone, and nothing is suspended. */
  until: Schema.NullOr(CalendarDate),
  /** Whether the mail leads to where all of it is paid at once. */
  hasLink: Schema.Boolean,
  /** Whether the invoices go along as files. */
  isEnclosed: Schema.Boolean,
  /** A template of the operator's own about invoices whose words the mail has, instead of those of a payment reminder. */
  templateId: Schema.NullOr(TemplateId),
});
export type Reminder = typeof Reminder.Type;

/** What reminders would bring with them, and the addresses that they would go to. */
export const ReminderPreview = Schema.Struct({
  readers: Schema.Array(Schema.Struct({ customerId: CustomerId, addresses: Schema.Array(Email) })),
  consequences: Consequences,
});
export type ReminderPreview = typeof ReminderPreview.Type;
