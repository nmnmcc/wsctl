/** Money that moved, as its page shows it to the customer who paid it or got it back. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { waitsUntil } from "./ContractWithdrawals.ts";
import { Money } from "./Money.ts";
import { PaymentView, Taken } from "./Payments.ts";
import { Purchase, Purchases } from "./Purchases.ts";
import { InvoiceName } from "./Reference.ts";
import { Installment } from "./Renewals.ts";
import { DomainStatus, ServiceStatus } from "./Vocabulary.ts";

/** How something stands that was paid for. */
const PaidState = Schema.TaggedUnion({
  Service: { status: ServiceStatus, waitsUntil },
  Domain: { status: DomainStatus, waitsUntil },
});

/** Something that a payment was for, and how long that lasts. */
export const PaidFor = Schema.Struct({
  what: Purchase,
  state: PaidState,
  /** The first day that is not paid for. Nothing for what is for no time. */
  until: Schema.NullOr(CalendarDate),
  /**
   * What is due for it next, for a service with its add-ons. Nothing for an add-on, for what is never due again, and if the
   * reader may not see it.
   */
  next: Schema.NullOr(Installment),
});
export type PaidFor = typeof PaidFor.Type;

export const OwnPaymentView = Schema.Struct({
  ...PaymentView.fields,
  /** All of it, and negative if it went to the customer. */
  amount: Money,
  /** When wsctl learned of it. */
  bookedAt: Schema.DateTimeUtc,
  /** Whether it was taken back, as the bank did, or never came. */
  isStruck: Schema.Boolean,
  /** What the payment provider took, if it was another currency. */
  taken: Schema.NullOr(Taken),
  /** The invoices that got a part of it, or gave one back. */
  invoices: Schema.Array(Schema.Struct({ ...InvoiceName.fields, about: Purchases, amount: Money })),
  /** What of it became credit of the account, or was taken from that. */
  credit: Money,
  /** What was paid back of it or taken out of the books as it was disputed, or the payment that it pays back. */
  related: Schema.Array(PaymentView),
  /** What it was for, as far as the customer still has it. Nothing for money that went back. */
  paidFor: Schema.Array(PaidFor),
});
export type OwnPaymentView = typeof OwnPaymentView.Type;
