/** What a view says of another record: what it is called, and the ID that leads to it. */
import { Schema } from "effect";

import { CalendarDate, isBefore } from "./CalendarDate.ts";
import { HoldKind, MoneyOnItsWay } from "./Hold.ts";
import { CustomerId, DomainId, InvoiceId, OrderId, ProductId, QuoteId, ServiceId, UserId } from "./Ids.ts";
import { HostName } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";
import { InvoiceStatus } from "./Vocabulary.ts";

/** The group that a customer belongs to. */
export const GroupName = Schema.Struct({ name: Schema.String });

export const CustomerName = Schema.Struct({
  id: CustomerId,
  name: Schema.String,
});
/** Someone who signs in to accounts. */
export const UserName = Schema.Struct({ id: UserId, name: Schema.String });

export const DomainName = Schema.Struct({ id: DomainId, name: HostName });
export const OrderName = Schema.Struct({ id: OrderId, number: Schema.String });
export const QuoteName = Schema.Struct({ id: QuoteId, number: Schema.String });
export const ProductName = Schema.Struct({ id: ProductId, name: TranslatedLine });

/** A service is known by its product and, if it has one, by its domain. */
export const ServiceName = Schema.Struct({ id: ServiceId, product: TranslatedLine, domain: Schema.NullOr(HostName) });

/** An invoice has no number as long as it is a draft. */
export const InvoiceName = Schema.Struct({
  id: InvoiceId,
  number: Schema.NullOr(Schema.String),
  status: InvoiceStatus,
  dueOn: CalendarDate,
  /** Why it is left alone although it is unpaid. */
  hold: Schema.NullOr(HoldKind),
});

/**
 * An invoice for whoever sees what it bills, such as an order, and perhaps no invoices. They learn that money is on its
 * way, so that nobody pays twice, and of nothing else for which it is left alone.
 */
export const InvoiceMention = Schema.Struct({ ...InvoiceName.fields, hold: Schema.NullOr(MoneyOnItsWay) });

/** Whether an invoice should have been paid. It is late from the day after it was due. */
export const isLate = (
  { dueOn, status }: Pick<typeof InvoiceName.Type, "dueOn" | "status">,
  today: CalendarDate,
): boolean => status === "unpaid" && isBefore(dueOn, today);
