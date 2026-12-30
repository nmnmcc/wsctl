/** What staff put on an invoice of their own accord: what waits to be invoiced, what is renewed early, and anything else. */
import { Schema } from "effect";

import { InvoiceEdit, WrittenLine } from "./Invoices.ts";
import { RenewalChoice } from "./Renewals.ts";

/** At least one thing has to be on it. */
export const Composition = Schema.Struct({
  /** The next period of each service and domain is invoiced now, and each billable item once, whatever is planned. */
  ...RenewalChoice.fields,
  /** What stands on it besides. */
  lines: Schema.Array(WrittenLine).check(Schema.isMaxLength(200)),
  due: InvoiceEdit.fields.due,
  /** Are printed on the invoice. */
  notes: InvoiceEdit.fields.notes,
  /** A draft has no number and can still change. Its customer does not see it. */
  isDraft: Schema.Boolean,
  /** Whether the customer gets the invoice by mail, unless it is a draft. */
  notify: Schema.Boolean,
});
export type Composition = typeof Composition.Type;
