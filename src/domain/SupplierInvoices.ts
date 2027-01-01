/**
 * What suppliers have sent to the operator as e-invoices, through Peppol or a national system for invoices. wsctl keeps the
 * files as they came, and can send them on to an address, such as that of whoever keeps the books. It pays none of them.
 */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { SupplierFileId, SupplierInvoiceId } from "./Ids.ts";
import { ModuleName } from "./Modules.ts";
import { Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import { Scan } from "./StoredFile.ts";
import { Email, OptionalLine } from "./Text.ts";
import { BillKind } from "./Vocabulary.ts";

/** A file of an invoice. */
export const SupplierFile = Schema.Struct({
  id: SupplierFileId,
  name: Schema.String,
  /** In bytes. */
  size: Schema.Int,
  scan: Scan,
});
export type SupplierFile = typeof SupplierFile.Type;

/** An invoice of a supplier, or a note that corrects one. */
export const SupplierInvoiceView = Schema.Struct({
  id: SupplierInvoiceId,
  kind: BillKind,
  /** The number that the supplier gave it. */
  number: Schema.String,
  supplier: Schema.Struct({ name: Schema.String, taxId: Schema.NullOr(Schema.String) }),
  issuedOn: CalendarDate,
  dueOn: Schema.NullOr(CalendarDate),
  /** With taxes. That of a credit note is above zero too. */
  total: Money,
  /** The access point or national system through which it came. */
  source: ModuleName,
  arrivedAt: Schema.DateTimeUtc,
  /** The original first, and then what came with it. */
  files: Schema.Array(SupplierFile),
  /** To which address it was sent on last, or is once its files are looked at. */
  forwardedTo: Schema.NullOr(Email),
  /** Nothing as long as it was not sent on. */
  forwardedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type SupplierInvoiceView = typeof SupplierInvoiceView.Type;

export const SupplierInvoiceFilter = Schema.Struct({
  /** Part of the number, or of the name or tax ID of the supplier. */
  search: Schema.optionalKey(OptionalLine),
  /** Only this one. */
  id: Schema.optionalKey(SupplierInvoiceId),
  ...inParts(SupplierInvoiceId),
});
export type SupplierInvoiceFilter = typeof SupplierInvoiceFilter.Type;

/** To whom an invoice is sent on. */
export const Forwarding = Schema.Struct({ to: Email });
export type Forwarding = typeof Forwarding.Type;

/** Where wsctl looks for invoices of suppliers, and when it did so last without a failure. */
export const InboxView = Schema.Struct({ name: ModuleName, lookedAt: Schema.DateTimeUtc });
export type InboxView = typeof InboxView.Type;
