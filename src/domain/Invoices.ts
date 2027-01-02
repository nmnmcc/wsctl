/** Invoices as customers and staff see them, and as staff write them. */
import { Schema, Struct } from "effect";

import { Buyer } from "./Accounts.ts";
import { orAllBut, SomeDays } from "./AllBut.ts";
import { Amount } from "./Amount.ts";
import { CalendarDate, Year } from "./CalendarDate.ts";
import { ClearanceView } from "./Clearances.ts";
import { CorrectionView } from "./Corrections.ts";
import { Printed } from "./CustomFields.ts";
import { Period } from "./Cycle.ts";
import { Format, Syntax } from "./Electronic.ts";
import { Hold } from "./Hold.ts";
import {
  ActivityId,
  CorrectionId,
  CreditEntryId,
  CustomerId,
  DomainId,
  InvoiceId,
  InvoiceItemId,
  JointPaymentId,
  PayMethodId,
  ServiceId,
  TicketId,
} from "./Ids.ts";
import { Language } from "./Language.ts";
import { GatewayName } from "./Modules.ts";
import { Money } from "./Money.ts";
import { Objecting } from "./Objections.ts";
import { inParts, ordering } from "./Page.ts";
import { Party } from "./Party.ts";
import { OpenLink } from "./PaymentLinks.ts";
import { FailureCause, KeptMethod, PaidBy, PaymentView, Receivers, StaffPaymentView, WaysToPay } from "./Payments.ts";
import { Purchase, Purchases } from "./Purchases.ts";
import { Pursuit } from "./Pursuit.ts";
import { Rate } from "./Rate.ts";
import { CustomerName, InvoiceName, OrderName } from "./Reference.ts";
import { Renewing } from "./Renewals.ts";
import { ofLate } from "./Since.ts";
import { TaxRecordView } from "./Submissions.ts";
import { TicketNumber } from "./Support.ts";
import { Charged, Shares, Taxable } from "./Tax.ts";
import { CurrencyCode, Description, HostName, Notes, OptionalLine } from "./Text.ts";
import { InvoiceItemKind, InvoiceStatus, Standing } from "./Vocabulary.ts";
import { WhoseWork } from "./WhoseWork.ts";

/** A line in the list of a customer's invoices. */
export const InvoiceEntry = Schema.Struct({
  ...InvoiceName.fields,
  issuedOn: CalendarDate,
  total: Money,
  /** What is still to be paid, with everything that corrects it. */
  balance: Money,
  /** Whether it is a proforma, which becomes an invoice with another number when it is paid. */
  isProforma: Schema.Boolean,
});
export type InvoiceEntry = typeof InvoiceEntry.Type;

/** A charge that comes by itself, and what is charged. */
export const Charge = Schema.Struct({
  day: CalendarDate,
  method: KeptMethod,
  /** The one that is charged as soon as that one is not kept any more. */
  next: Schema.NullOr(KeptMethod),
});

/** A payment that is waited for. */
export const UnderWay = Schema.Struct({
  /** How it is made and what its processor calls it, as far as anybody told. */
  gateway: Schema.NullOr(Schema.String),
  reference: Schema.NullOr(Schema.String),
  /** The day on which it is taken from a bank account, if the operator does that themselves. */
  on: Schema.NullOr(CalendarDate),
  /** The last day on which it is waited for. Then everything goes on. */
  until: CalendarDate,
});
export type UnderWay = typeof UnderWay.Type;

/** The first and the last of some days on which something can be charged. */
export const ChargeSpan = Schema.Struct({ from: CalendarDate, until: CalendarDate });

/** A line in the list of a customer's own invoices: what it is for, how it was or will be paid, and what comes if it is not. */
export const OwnInvoiceEntry = Schema.Struct({
  ...InvoiceEntry.fields,
  about: Purchases,
  /** What money came for it so far, each way once. */
  paidBy: Schema.Array(PaidBy),
  /** Whether some of it was paid with the credit of the account. */
  usesCredit: Schema.Boolean,
  /** What is charged for it by itself, and when. Nothing if the customer pays it by hand. */
  charge: Schema.NullOr(Charge),
  /** The payment that is under way, if one is. */
  awaited: Schema.NullOr(UnderWay),
  /** The day on which the first service on it is suspended if nobody pays until then. */
  suspendsOn: Schema.NullOr(CalendarDate),
});
export type OwnInvoiceEntry = typeof OwnInvoiceEntry.Type;

/** Some days of a cycle that an amount pays for, or that are paid back with it. */
export const LinePart = Schema.Struct({
  /** What the days are for, in the language of the invoice. */
  name: Schema.String,
  /** What the whole cycle costs. */
  price: Amount,
  days: Schema.Int,
  /** How many days the cycle has. What is paid once is for one day of one. */
  of: Schema.Int,
  /** What the days cost. It is negative if they are paid back. */
  amount: Amount,
});
export type LinePart = typeof LinePart.Type;

export const InvoiceLine = Schema.Struct({
  id: InvoiceItemId,
  description: Schema.String,
  amount: Amount,
  taxable: Schema.Boolean,
  /** The rate of all taxes on it, if the lines of the invoice have different ones. */
  taxRate: Schema.NullOr(Rate),
  /** The code that authorities have for what it sells, as it was when the invoice was issued. Empty if there is none. */
  code: Schema.String,
  /** The time that it pays for. */
  period: Schema.NullOr(Period),
  /** How the amount comes about if that is not the price of one cycle. They add up to it. */
  parts: Schema.Array(LinePart),
  /** The custom fields of the service that it is for, if they are printed, as they were when it was issued. */
  fields: Schema.Array(Printed),
});
export type InvoiceLine = typeof InvoiceLine.Type;

/** What the credit of the customer paid of an invoice on a day, or with a negative amount what went back there. */
export const FromCredit = Schema.Struct({ id: CreditEntryId, day: CalendarDate, amount: Amount });
export type FromCredit = typeof FromCredit.Type;

/** An attempt to pay that failed. What the provider said about it is for staff. */
export const FailedPayment = Schema.Struct({
  id: ActivityId,
  at: Schema.DateTimeUtc,
  gateway: Schema.String,
  /** The name of the kept payment method, or empty if none was charged. */
  method: Schema.String,
  /** The same if it is still kept. */
  payMethodId: Schema.NullOr(PayMethodId),
  /** What was charged, as far as it is known. */
  amount: Schema.NullOr(Money),
  /** Why, if anybody tells. */
  cause: Schema.NullOr(FailureCause),
});

/** The same for staff, in the words of the provider, which have its own code for the reason where it tells one. */
export const StaffFailedPayment = Schema.Struct({ ...FailedPayment.fields, said: Schema.String });
export type StaffFailedPayment = typeof StaffFailedPayment.Type;

/** An invoice as its customer sees it, and what corrects it. All amounts are in the currency of the total. */
export const InvoiceView = Schema.Struct({
  ...InvoiceEntry.fields,
  paidOn: Schema.NullOr(CalendarDate),
  /** Who issued it and who pays it, as they were when it was issued. */
  seller: Party,
  buyer: Party,
  /** The state in which it counts as supplied, with its number, as a tax invoice of India names it. Empty anywhere else. */
  supplyPlace: Schema.String,
  /** The custom fields of the customer that are printed on it, as they were when it was issued. */
  fields: Schema.Array(Printed),
  lines: Schema.Array(InvoiceLine),
  /** Less the taxes, if the prices contain them. */
  subtotal: Amount,
  taxes: Schema.Array(Charged),
  taxInclusive: Schema.Boolean,
  /** Its credit notes and debit notes, each with what its e-invoice is, if it has one. */
  corrections: Schema.Array(
    Schema.Struct({
      ...CorrectionView.fields,
      einvoice: Schema.NullOr(Format),
      syntaxes: Schema.Array(Syntax),
      isHeld: Schema.Boolean,
    }),
  ),
  /** The invoice that took its place. */
  replacedBy: Schema.NullOr(InvoiceName),
  /** The invoices whose place it took. */
  replaces: Schema.Array(InvoiceName),
  /** Money received less what was paid back. */
  paid: Amount,
  /** What came from the customer's credit less what went there. */
  credit: Amount,
  payments: Schema.Array(PaymentView),
  notes: Schema.String,
  /** The number of the customer's own order, if they have named one. */
  purchaseOrder: Schema.String,
  /** Nothing unless it is unpaid, and no payment for it is under way. */
  ways: Schema.NullOr(WaysToPay),
  /** The latest payment of several invoices at once that it can be paid with, as long as it is unpaid. */
  together: Schema.NullOr(JointPaymentId),
  /** What its e-invoice is, if it has one. One for an account that receives the PDF alone is for staff. */
  einvoice: Schema.NullOr(Format),
  /** The syntaxes in which there is a file of it. */
  syntaxes: Schema.Array(Syntax),
  /** Whether its customer has to wait for the document until a national system for invoices has taken it. */
  isHeld: Schema.Boolean,
});
export type InvoiceView = typeof InvoiceView.Type;

/** The same for its customer, with what it is for, what was tried to pay it, and what comes next. */
export const OwnInvoiceView = Schema.Struct({
  ...InvoiceView.fields,
  ...OwnInvoiceEntry.fields,
  /**
   * With what else it can be paid while a transfer is waited for that its customer has announced, once they take that back.
   * Nothing if there is nothing else.
   */
  instead: Schema.NullOr(WaysToPay),
  /** The orders that it is the first payment of. */
  orders: Schema.Array(OrderName),
  /** The days to which its customer can move the next charge, from the one on which it would be by itself. */
  movable: Schema.NullOr(ChargeSpan),
  /** Whether the customer has said that it is wrong, or could. Null if the operator takes that as any other ticket. */
  objecting: Schema.NullOr(Objecting),
  /**
   * What an authority said last of the tax ID of the buyer, if the invoice has no taxes because of it. Nothing if none was
   * asked.
   */
  taxIdCheck: Schema.NullOr(
    Schema.Struct({
      number: Schema.String,
      isValid: Schema.Boolean,
      name: Schema.String,
      checkedAt: Schema.DateTimeUtc,
      /** When the authority is asked again. Nothing if the customer has another number by now. */
      nextOn: Schema.NullOr(CalendarDate),
    }),
  ),
  /** The links with which somebody else can pay it still. */
  links: Schema.Array(OpenLink),
  /** The attempts to pay it that failed, the latest first. */
  failures: Schema.Array(FailedPayment),
  /** Whether the last attempt to pay it is known to have failed, so that nobody waits for it. */
  lastFailed: Schema.Boolean,
  /** What it costs and ends after today if nobody pays it, day by day. The mails about it are not named. */
  steps: Schema.Array(Pursuit),
  fromCredit: Schema.Array(FromCredit),
  receipt: Receivers,
});
export type OwnInvoiceView = typeof OwnInvoiceView.Type;

/** A service or a domain that waits for a payment. */
export const Stake = Schema.Struct({
  what: Purchase,
  /** What happens to it next if nobody pays. Nothing if it goes on nevertheless. */
  next: Schema.NullOr(Pursuit),
  /** The first day that is not paid for once the payment is there. Nothing if it is for no time. */
  until: Schema.NullOr(CalendarDate),
});
export type Stake = typeof Stake.Type;

/** Several invoices that are paid at once. What was paid in another way meanwhile is not asked for again. */
export const JointPaymentView = Schema.Struct({
  id: JointPaymentId,
  invoices: Schema.Array(Schema.Struct({ ...InvoiceEntry.fields, ...Struct.pick(OwnInvoiceEntry.fields, ["about"]) })),
  /** What is left to pay for all of them, or what is on its way if that is all. */
  balance: Money,
  /** What waits for that, beginning with what is due first. */
  stakes: Schema.Array(Stake),
  /** What came for them so far, and what was paid back. */
  payments: Schema.Array(PaymentView),
  fromCredit: Schema.Array(FromCredit),
  /** The payment that is under way, if one is. */
  awaited: Schema.NullOr(UnderWay),
  /** What of that is net and what is tax. Null if some of it was paid already, or an invoice was corrected. */
  shares: Schema.NullOr(Shares),
  /** Nothing is left to pay without it. */
  ways: Schema.NullOr(WaysToPay),
  /** Whether the last attempt to pay them together is known to have failed, so that nobody waits for it. */
  lastFailed: Schema.Boolean,
  receipt: Receivers,
});
export type JointPaymentView = typeof JointPaymentView.Type;

/** How an unpaid invoice is to be paid: with what its customer has left for that, or in a way that they chose. */
export const InvoiceWay = Schema.Struct({
  gateway: GatewayName,
  method: Schema.NullOr(
    Schema.Struct({
      label: Schema.String,
      /** Whether its last month has passed, so that it cannot be charged. */
      isEnded: Schema.Boolean,
    }),
  ),
});
export type InvoiceWay = typeof InvoiceWay.Type;

/** The latest mail about an invoice that its customer got. */
export const LastMail = Schema.Struct({
  what: Schema.Literals(["invoice", "reminder", "notice"]),
  on: CalendarDate,
});
export type LastMail = typeof LastMail.Type;

/** A line in the list of invoices that staff see. */
export const StaffInvoiceEntry = Schema.Struct({
  ...InvoiceEntry.fields,
  customer: CustomerName,
  /** What it is for. */
  about: Purchases,
  /** Nothing unless it is unpaid, and if its customer pays as they like. */
  way: Schema.NullOr(InvoiceWay),
  /** What is done about it next if nobody pays it. */
  next: Schema.NullOr(Pursuit),
  last: Schema.NullOr(LastMail),
  /** Whether somebody disputes a payment of it, and that is not over. */
  isDisputed: Schema.Boolean,
});
export type StaffInvoiceEntry = typeof StaffInvoiceEntry.Type;

/** An invoice as staff see it. */
export const StaffInvoiceView = Schema.Struct({
  ...InvoiceView.fields,
  customer: CustomerName,
  /** The language in which the customer reads it. */
  language: Language,
  /** The orders that it is the first payment of. */
  orders: Schema.Array(
    Schema.Struct({
      ...OrderName.fields,
      /** Whether something of it still has to be accepted or set up. */
      isPending: Schema.Boolean,
    }),
  ),
  /** The ticket in which the customer says that it is wrong. */
  tickets: Schema.Array(Schema.Struct({ id: TicketId, number: TicketNumber, subject: Schema.String })),
  lines: Schema.Array(
    Schema.Struct({
      ...InvoiceLine.fields,
      /** What it bills in words, without what the document says of it in columns of its own. */
      what: Schema.String,
      quantity: Schema.Int,
      /** Nothing if the amount cannot be divided by the quantity. */
      unitPrice: Schema.NullOr(Amount),
      /** Whether the document has its period in a column, and not in the words. */
      isTimed: Schema.Boolean,
      /** The debit note that added it. The others are on the invoice itself. */
      correctionId: Schema.NullOr(CorrectionId),
      kind: InvoiceItemKind,
      taxClassId: Taxable.fields.taxClassId,
      standing: Standing,
      /** How much of it credit notes took back. */
      credited: Amount,
      serviceId: Schema.NullOr(ServiceId),
      domainId: Schema.NullOr(DomainId),
      /** Whether it is for a time of a service or domain. Who takes it back decides what becomes of that time. */
      coversTime: Schema.Boolean,
    }),
  ),
  payments: Schema.Array(StaffPaymentView),
  /** What a service for sales taxes is told of it and of what corrects it. */
  taxRecords: Schema.Array(TaxRecordView),
  /** What a national system for invoices was told of it and of what corrects it, the first before the others. */
  clearances: Schema.Array(ClearanceView),
  hold: Schema.NullOr(Hold),
  /** How it is to be paid, which decides who is charged. */
  gateway: Schema.NullOr(GatewayName),
  /** What is to be known of it before it is issued. Nothing once it is. */
  draft: Schema.NullOr(
    Schema.Struct({
      /** When it was written last. */
      writtenAt: Schema.DateTimeUtc,
      /** The credit that is there for it. */
      credit: Money,
      /** Whether that is used unless somebody says otherwise. */
      usesCredit: Schema.Boolean,
      /** Whether another customer can get it, as nothing on it belongs to this one. */
      isForOthers: Schema.Boolean,
    }),
  ),
});
export type StaffInvoiceView = typeof StaffInvoiceView.Type;

/** Customers do not see drafts. */
export const IssuedStatus = InvoiceStatus.pick(["unpaid", "paid", "cancelled", "refunded"]);

/** Which of the invoices of the account are meant. */
export const OwnInvoiceSelection = Schema.Struct({
  status: Schema.optionalKey(IssuedStatus),
  /** A part of a number or of what is on an invoice, or an amount. */
  search: Schema.optionalKey(OptionalLine),
  /** The name of a website or domain that they are for. */
  site: Schema.optionalKey(HostName),
  /** The year in which they were issued. */
  year: Schema.optionalKey(Year),
});
export type OwnInvoiceSelection = typeof OwnInvoiceSelection.Type;

export const OwnInvoiceFilter = Schema.Struct({
  ...OwnInvoiceSelection.fields,
  ...inParts(InvoiceId),
});
export type OwnInvoiceFilter = typeof OwnInvoiceFilter.Type;

/** By what the invoices of an account can be narrowed down, and what stands above them. */
export const OwnInvoiceSummary = Schema.Struct({
  /** The credit that there is now. */
  credit: Money,
  /** What is kept to be charged for whatever has no way to pay of its own. */
  method: Schema.NullOr(KeptMethod),
  /** Whether that is charged by itself. The customer may pay everything by hand all the same. */
  isAutomatic: Schema.Boolean,
  /** The money that came this year, less what went back. */
  paidThisYear: Money,
  /** The years in which invoices were issued, the latest first. */
  years: Schema.Array(Year),
  /** The websites and domains that invoices are for. */
  sites: Schema.Array(HostName),
});
export type OwnInvoiceSummary = typeof OwnInvoiceSummary.Type;

/** The columns of the list as a file. */
export const OwnInvoiceColumn = Schema.Literals([
  "number",
  "issuedOn",
  "dueOn",
  "contents",
  "gateway",
  "status",
  "amount",
  "outstanding",
]);
export type OwnInvoiceColumn = typeof OwnInvoiceColumn.Type;

/** What comes next by itself: an invoice is issued, it is charged, or it is due to be paid by hand. */
export const ScheduledStep = Schema.Literals(["invoice", "charge", "due"]);
export type ScheduledStep = typeof ScheduledStep.Type;

export const Scheduled = Schema.Struct({
  day: CalendarDate,
  step: ScheduledStep,
  /** The invoice that waits for its payment, or what will be on one. */
  about: Schema.Union([
    Schema.TaggedStruct("Invoice", InvoiceName.fields),
    Schema.TaggedStruct("Renewal", { what: Renewing }),
  ]),
  /** What is charged. */
  method: Schema.NullOr(KeptMethod),
  /** What is charged as soon as that is not kept any more. */
  next: Schema.NullOr(KeptMethod),
  amount: Money,
});
export type Scheduled = typeof Scheduled.Type;

/**
 * The parts of the list that staff go through every day. An unpaid invoice may be late, left alone, or both. `refused` are
 * those of which a national system for invoices has not taken all documents.
 */
export const InvoiceShelf = Schema.Literals(["unpaid", "overdue", "held", "refused", "draft"]);
export type InvoiceShelf = typeof InvoiceShelf.Type;

/** By what the staff's list can be put in order. A number follows the one before it, as invoices do. */
export const InvoiceOrder = ordering({
  traits: { number: "age", issuedOn: "number", dueOn: "number", total: "number", balance: "number" },
  usual: { by: "number", isDescending: true },
});

const narrowing = {
  /** Issued on this day or later. */
  issuedFrom: Schema.optionalKey(CalendarDate),
  /** Issued on this day or earlier. */
  issuedUntil: Schema.optionalKey(CalendarDate),
  /** Late for at least so many days. With 0 it is due today or was before. */
  lateBy: Schema.optionalKey(orAllBut(SomeDays)),
  /** Who looks after it while it is overdue. */
  assignee: Schema.optionalKey(WhoseWork),
  /** How it is to be paid, or how some of it was. */
  gateway: Schema.optionalKey(orAllBut(GatewayName)),
  currency: Schema.optionalKey(orAllBut(CurrencyCode)),
  /** Part of a number, what a customer is called, or an amount. */
  search: Schema.optionalKey(OptionalLine),
  customerId: Schema.optionalKey(CustomerId),
  /** With a line for this service, for a change of it, or for what it has used. */
  serviceId: Schema.optionalKey(ServiceId),
  /**
   * A status, or a part of the unpaid ones: those that are late, and those that are left alone. `refused` are those of which
   * a national system for invoices has not taken all documents.
   */
  status: Schema.optionalKey(orAllBut(Schema.Literals([...InvoiceStatus.literals, "overdue", "held", "refused"]))),
};

export const StaffInvoiceFilter = Schema.Struct({
  ...narrowing,
  ...InvoiceOrder.fields,
});
export type StaffInvoiceFilter = typeof StaffInvoiceFilter.Type;

/** Which invoices a program wants, that may know the others. */
export const InvoicesWanted = Schema.Struct({ ...StaffInvoiceFilter.fields, ...ofLate });
export type InvoicesWanted = typeof InvoicesWanted.Type;

/** Which invoices are added up. */
export const InvoiceSumsFilter = Schema.Struct(narrowing);
export type InvoiceSumsFilter = typeof InvoiceSumsFilter.Type;

/** What the list comes to. */
export const InvoiceSums = Schema.Struct({
  /** How many match in each part of the list, whichever of them is asked for. */
  counts: Schema.Struct({
    all: Schema.Int,
    unpaid: Schema.Int,
    overdue: Schema.Int,
    held: Schema.Int,
    refused: Schema.Int,
    draft: Schema.Int,
  }),
  /** What is still to be paid for those that match, in each currency by itself. */
  owed: Schema.Array(Money),
  /** What all of that is worth in the currency of the operator. */
  worth: Money,
  /** How many units of each other currency among them one unit of that is worth. */
  rates: Schema.Array(Schema.Struct({ code: CurrencyCode, rate: Schema.Finite })),
  /** Of the overdue ones that match. Null if there are none. */
  late: Schema.NullOr(
    Schema.Struct({
      customers: Schema.Int,
      /** The day on which the first of them was due. */
      since: CalendarDate,
      /** The day on which the first service is suspended for one of them. Null if none is. */
      suspendsOn: Schema.NullOr(CalendarDate),
    }),
  ),
});
export type InvoiceSums = typeof InvoiceSums.Type;

export const WrittenLine = Schema.Struct({ description: Description, amount: Amount, ...Taxable.fields });

const linesOf = <S extends Schema.Constraint>(line: S) =>
  Schema.Array(line).check(Schema.isMinLength(1), Schema.isMaxLength(200));

/** For how many days staff let a customer wait with the payment if they say nothing else. */
export const usualDays = 14;

/** An invoice without a number as it shall be. */
export const InvoiceEdit = Schema.Struct({
  due: CalendarDate,
  /** Are printed on the invoice. */
  notes: Notes,
  /** One with an ID is a line that the invoice has. Lines that are left out are taken off. */
  lines: linesOf(Schema.Struct({ ...WrittenLine.fields, id: Schema.optionalKey(InvoiceItemId) })),
});
export type InvoiceEdit = typeof InvoiceEdit.Type;

/** The same of a draft, which can also be for somebody else than at first. */
export const DraftEdit = Schema.Struct({
  ...InvoiceEdit.fields,
  /**
   * Whom it is for. Another customer gets it as a new draft, with their own taxes. That one has to pay in the same currency,
   * and all lines have to be written by hand. Without this, it stays with whoever has it.
   */
  customer: Schema.optionalKey(CustomerId),
});
export type DraftEdit = typeof DraftEdit.Type;

/** How a draft is issued. */
export const Issuance = Schema.Struct({
  /** Whether the customer gets it by mail. */
  announce: Schema.Boolean,
  /**
   * Whether the credit of the customer pays what it can of it. Without this, it does so if the customer or the operator has
   * chosen that for all new invoices.
   */
  usesCredit: Schema.optionalKey(Schema.Boolean),
  /** What it says from now on, if it changes first. */
  edit: Schema.optionalKey(DraftEdit),
});
export type Issuance = typeof Issuance.Type;

/** An invoice as it should have been, and why it was not. */
export const InvoiceReplacement = Schema.Struct({
  ...InvoiceEdit.fields,
  /**
   * Whom the new one names, and whose taxes it has. The account of the customer stays as it is. Without it, that is whoever
   * pays for the account now.
   */
  buyer: Schema.optionalKey(Buyer),
  /** Is printed on the credit note that takes the old one back. */
  reason: OptionalLine,
  /** Whether the customer gets both documents by mail. */
  notify: Schema.Boolean,
});
export type InvoiceReplacement = typeof InvoiceReplacement.Type;

/** Several unpaid invoices that become one. */
export const InvoiceMerger = Schema.Struct({
  invoices: Schema.Array(InvoiceId).check(Schema.isMinLength(2), Schema.isMaxLength(50), Schema.isUnique()),
});
export type InvoiceMerger = typeof InvoiceMerger.Type;

/** What the account owes. */
export const Owed = Schema.Struct({
  /** What can be paid now. Left out is what a payment is under way for. */
  balance: Money,
  /** That for which one is under way, such as a transfer that the customer has announced. */
  underWay: Money,
  /** The unpaid invoices, those that are due first before the others. */
  invoices: Schema.Array(OwnInvoiceEntry),
});
export type Owed = typeof Owed.Type;

/** The lines of a draft that move to another one, and the day until which that one is to be paid. */
export const InvoiceSplit = Schema.Struct({
  lines: Schema.Array(InvoiceItemId).check(Schema.isMinLength(1), Schema.isUnique()),
  due: CalendarDate,
});
export type InvoiceSplit = typeof InvoiceSplit.Type;

/** How an invoice is withdrawn. */
export const Withdrawal = Schema.Struct({
  /**
   * What becomes of the time that it is for, as with a credit note. If that is dropped, the orders that wait for the
   * invoice are cancelled with it, and only what is for anything else is invoiced again.
   */
  time: Schema.NullOr(Schema.Literals(["waived", "rebilled", "dropped"])),
  /** Is printed on the credit note. Without one, the note says only that the invoice is cancelled. */
  reason: OptionalLine,
  /** Whether the customer gets the credit note by mail. There is none for a draft or a proforma. */
  notify: Schema.Boolean,
});
export type Withdrawal = typeof Withdrawal.Type;

/** What is due now, invoiced at once. */
export const DueInvoicing = Schema.Struct({
  /** Whether the customer is mailed the invoices, as the daily work would. */
  notify: Schema.Boolean,
});
export type DueInvoicing = typeof DueInvoicing.Type;

/** How an invoice is to be paid, which decides who is charged. Without a way, as the customer likes. */
export const WayChoice = Schema.Struct({ gateway: Schema.NullOr(GatewayName) });
export type WayChoice = typeof WayChoice.Type;
