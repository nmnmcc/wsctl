/** What another system has invoiced in some days, beside what wsctl would have invoiced in them with the same customers. */
import { Schema } from "effect";

import { Amount } from "./Amount.ts";
import { CalendarDate, daysUntil } from "./CalendarDate.ts";
import { ImportPlan, ImportProblem, ImportSource } from "./Imports.ts";
import { Currency, Money } from "./Money.ts";
import { fitting } from "./Problem.ts";

/**
 * The days that are compared: after the one on which the first files were written, up to the one on which the later ones
 * were. They are at most a year.
 */
export const ComparedDays = Schema.Struct({ from: CalendarDate, until: CalendarDate }).check(
  fitting("until", "end_after_start", ({ from, until }) => daysUntil(from, until) > 0),
  fitting("until", "within_a_year", ({ from, until }) => daysUntil(from, until) <= 366),
);
export type ComparedDays = typeof ComparedDays.Type;

/** How the files are read, and which days are compared. */
export const ComparisonOrder = Schema.Struct({ plan: ImportPlan, days: ComparedDays });
export type ComparisonOrder = typeof ComparisonOrder.Type;

/** An invoice as one of the two has it. */
export const ComparedInvoice = Schema.Struct({
  /** Nothing if it has none, as what wsctl would have written. */
  number: Schema.NullOr(Schema.String),
  issuedOn: CalendarDate,
  dueOn: Schema.NullOr(CalendarDate),
  /** With all taxes. */
  total: Amount,
  tax: Amount,
  lines: Schema.Array(Schema.Struct({ description: Schema.String, amount: Amount })),
});
export type ComparedInvoice = typeof ComparedInvoice.Type;

/** An invoice that both have with other amounts, or that only one of them has. */
export const InvoiceDifference = Schema.Struct({
  /** The customer, by the ID that they have there. */
  customer: Schema.Struct({ id: Schema.String, name: Schema.String }),
  currency: Currency,
  there: Schema.NullOr(ComparedInvoice),
  here: Schema.NullOr(ComparedInvoice),
});
export type InvoiceDifference = typeof InvoiceDifference.Type;

/** What came of a comparison. */
export const ImportComparison = Schema.Struct({
  source: ImportSource,
  ...ComparedDays.fields,
  /** What is wrong with the files that it begins with. As long as there is anything, nothing is compared. */
  faults: Schema.Array(ImportProblem),
  /** The same for the later files. */
  laterFaults: Schema.Array(ImportProblem),
  /** How many records of the first files are rejected. What belongs to them is only there. */
  refused: Schema.Int,
  /** How many invoices both have with the same total and the same taxes. */
  equal: Schema.Int,
  /** How many of these wsctl would have written so many days later, or earlier if that is less than nothing. */
  shifts: Schema.Array(Schema.Struct({ days: Schema.Int, count: Schema.Int })),
  /** How many invoices of the later files are left out: of customers who came since, and for what was ordered since. */
  others: Schema.Int,
  /** What the invoices that are compared come to, in each currency. */
  sums: Schema.Array(Schema.Struct({ there: Money, here: Money })),
  differences: Schema.Array(InvoiceDifference),
});
export type ImportComparison = typeof ImportComparison.Type;
