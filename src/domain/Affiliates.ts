/** Customers who bring others, and the commission that they earn. */
import { Array, Schema, SchemaIssue } from "effect";

import { type Amount, Positive } from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { Charge } from "./Charge.ts";
import { Cycle } from "./Cycle.ts";
import { AffiliateId, CommissionId, CustomerId, DomainId, PayoutId, ReferralId, ServiceId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import { AccountEnding, OwnPayouts } from "./Payouts.ts";
import { expects } from "./Problem.ts";
import { Purchase } from "./Purchases.ts";
import * as Rate from "./Rate.ts";
import { CustomerName, InvoiceName } from "./Reference.ts";
import { some } from "./Several.ts";
import { compute, Policy } from "./Tax.ts";
import { Extension, Line, OptionalLine, Slug } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";

/** What the link of an affiliate ends with, as they choose it themselves. */
export const AffiliateCode = Schema.String.check(Schema.isPattern(/^[a-z0-9]{3,20}$/, expects("affiliate_code")));

export const AffiliateChoice = Schema.Struct({
  /** Links with another code that the affiliate had before lead to nobody any more. */
  code: AffiliateCode,
});
export type AffiliateChoice = typeof AffiliateChoice.Type;

/**
 * What an affiliate who has a business says to get invoices about their commission, which the operator writes in their
 * place. Saying it is the agreement that the law wants for that.
 */
export const SelfBilling = Schema.Struct({
  /** The number under which tax authorities know the business, such as a VAT number. */
  taxNumber: Line.check(Schema.isMaxLength(40)),
  /** Whether the business charges taxes. Small ones often charge none. */
  isTaxed: Schema.Boolean,
});
export type SelfBilling = typeof SelfBilling.Type;

/** Whether an affiliate gets such invoices, or nothing if they get none, as somebody without a business does. */
export const SelfBillingChoice = Schema.Struct({ billing: Schema.NullOr(SelfBilling) });
export type SelfBillingChoice = typeof SelfBillingChoice.Type;

/** What an affiliate has earned, in the currency of the account. */
const balance = {
  /** Can be paid out now. Negative if commission was taken back after it was paid out. */
  payable: Money,
  /** Those who were brought could still get their money back. */
  maturing: Money,
  paidOut: Money,
  /** What they got for joining. It is a part of `maturing` until some commission can be paid out, and then of `payable`. */
  gift: Money,
  /** What they had earned in the system that the operator used before, and were not paid there. It is a part of `payable`, or paid out. */
  carried: Money,
};

/** What an affiliate earns with each payment of someone they brought. */
export const AffiliateTerms = Schema.Struct({
  commission: Charge,
  /** Whether renewals earn it too. */
  recurring: Schema.Boolean,
});
export type AffiliateTerms = typeof AffiliateTerms.Type;

/** The same as an affiliate reads it, where a fixed commission is in the currency of their account. */
export const OwnTerms = Schema.Struct({
  ...AffiliateTerms.fields,
  commission: Schema.TaggedUnion({ Share: Charge.cases.Share.fields, Fixed: { amount: Money } }),
});
export type OwnTerms = typeof OwnTerms.Type;

/** What an affiliate has brought: a service, which can be an add-on of another, or a domain. */
export const Brought = Schema.TaggedUnion({ Service: { id: ServiceId }, Domain: { id: DomainId } });
export type Brought = typeof Brought.Type;

/** What affiliates earn with a product, whatever they earn with the others. */
export const ProductCommission = Schema.TaggedUnion({
  /** Nothing. */
  None: {},
  Own: AffiliateTerms.fields,
});
export type ProductCommission = typeof ProductCommission.Type;

/** The commission of a product. Without one, affiliates earn with it what they earn with any other. */
export const ProductCommissionChoice = Schema.Struct({ commission: Schema.NullOr(ProductCommission) });
export type ProductCommissionChoice = typeof ProductCommissionChoice.Type;

/** What an affiliate earns with a product of the store. */
export const PromotedProduct = Schema.Struct({
  /** The page of the product is named by its group and by itself. */
  group: Slug,
  slug: Slug,
  name: TranslatedLine,
  /** The shortest cycle in which it can be ordered, and what it costs then. */
  cycle: Cycle,
  price: Money,
  /** Nothing if it earns nothing. */
  terms: Schema.NullOr(OwnTerms),
  /** What one payment of that price brings. */
  commission: Money,
});
export type PromotedProduct = typeof PromotedProduct.Type;

/** What the account earns by bringing others, or would earn if it joined. */
export const AffiliateProgram = Schema.Struct({
  ...OwnTerms.fields,
  /** For how many days whoever followed the link counts as brought by the affiliate. */
  remembersFor: Schema.Int,
  /** How many days after a payment its commission can be paid out. */
  maturesAfter: Schema.Int,
  /** Less is not paid out. */
  minimum: Money,
  /** What whoever joins now gets for it. It can be paid out with the first commission. */
  gift: Money,
  /** Whether it can be sent to a bank account, and not only become credit. */
  toBank: Schema.Boolean,
  /** Whether affiliates who have a business can get invoices about their commission, which the operator writes. */
  isBilled: Schema.Boolean,
  products: Schema.Array(PromotedProduct),
});
export type AffiliateProgram = typeof AffiliateProgram.Type;

/** How many months, this one included, an affiliate sees the visits of. */
export const shownMonths = 6;

/** An affiliate as they see themselves. */
export const AffiliateView = Schema.Struct({
  code: Schema.String,
  /** Whoever follows it and orders was brought by the affiliate. */
  link: Schema.URLFromString,
  ...balance,
  /** How many customers they have brought. */
  customers: Schema.Int,
  /** What the last months have brought. */
  lately: Schema.Struct({
    /** How many followed the link in each month, which is named by its first day. The earliest comes first. */
    visitors: Schema.Array(Schema.Struct({ month: CalendarDate, count: Schema.Int })),
    orders: Schema.Int,
    /** For how many invoices the commission was taken back, or the payment. */
    takenBack: Schema.Int,
  }),
  /** What they can have sent to a bank account, and what waits to be sent. */
  payouts: OwnPayouts,
  /** What they have said to get invoices about their commission, or nothing if they get none. */
  billing: Schema.NullOr(SelfBilling),
  /** Whether staff have stopped them: their link brings them nothing, and they get nothing paid out until they go on. */
  isStopped: Schema.Boolean,
});
export type AffiliateView = typeof AffiliateView.Type;

/** How much of what was earned becomes credit. */
export const PayoutToCredit = Schema.Struct({ amount: Positive });
export type PayoutToCredit = typeof PayoutToCredit.Type;

/** What somebody bought whom the reader does not know. The name of a domain could say who that is. */
export const SoldByOthers = Schema.TaggedUnion({
  Product: { name: TranslatedLine },
  Domain: { extension: Extension },
});
export type SoldByOthers = typeof SoldByOthers.Type;

/** A commission as the affiliate sees it. Who paid is not their business. */
export const CommissionEntry = Schema.Struct({
  id: CommissionId,
  /** What was bought, unless it was erased with the account of whoever bought it. */
  sold: Schema.NullOr(SoldByOthers),
  /** Whether it was not the first payment for that. */
  isRenewal: Schema.Boolean,
  /** What the customer has paid for it and not got back, in the currency in which they paid. */
  paid: Money,
  /** The share of that without taxes, or nothing if the commission does not depend on it. */
  rate: Schema.NullOr(Rate.Rate),
  /** What it brings. */
  amount: Money,
  /** The day from which it can be paid out, or nothing if nothing is left of the payment. */
  maturesOn: Schema.NullOr(CalendarDate),
  /** Whether staff have taken it back. */
  reversed: Schema.Boolean,
  createdAt: Schema.DateTimeUtc,
});
export type CommissionEntry = typeof CommissionEntry.Type;

export const CommissionState = Schema.Literals(["maturing", "payable", "takenBack"]);
export type CommissionState = typeof CommissionState.Type;

export const stateOf = (
  { maturesOn, reversed }: Pick<CommissionEntry, "maturesOn" | "reversed">,
  today: CalendarDate,
): CommissionState => (reversed || maturesOn === null ? "takenBack" : maturesOn > today ? "maturing" : "payable");

/** The columns of the file with the commissions of an affiliate. */
export const CommissionColumn = Schema.Literals([
  "day",
  "product",
  "payment",
  "share",
  "status",
  "maturesOn",
  "commission",
]);
export type CommissionColumn = typeof CommissionColumn.Type;

export const StaffCommissionEntry = Schema.Struct({
  ...CommissionEntry.fields,
  /** What was paid for, as it was then. */
  purchase: Schema.NullOr(Purchase),
  invoice: InvoiceName,
  /** Who paid. */
  customer: CustomerName,
});
export type StaffCommissionEntry = typeof StaffCommissionEntry.Type;

export const CommissionFilter = Schema.Struct(inParts(CommissionId));
export type CommissionFilter = typeof CommissionFilter.Type;

export const PayoutEntry = Schema.Struct({
  id: PayoutId,
  /** What it took of the commission. */
  amount: Money,
  /** The invoice about it that the operator has written in the place of the affiliate, if they get such ones. */
  bill: Schema.NullOr(
    Schema.Struct({
      number: Schema.String,
      /** What the affiliate got, with the taxes that they charge. */
      total: Money,
    }),
  ),
  /** Under which it was paid, or nothing if it became credit. */
  reference: Schema.NullOr(Schema.String),
  paidOn: CalendarDate,
});
export type PayoutEntry = typeof PayoutEntry.Type;

export const PayoutFilter = Schema.Struct(inParts(PayoutId));
export type PayoutFilter = typeof PayoutFilter.Type;

/** A line in the list of affiliates. */
export const AffiliateEntry = Schema.Struct({
  id: AffiliateId,
  code: Schema.String,
  customer: CustomerName,
  /** Since when they are stopped, if they are. They earn nothing meanwhile, and cannot have anything paid out by themselves. */
  stoppedOn: Schema.NullOr(CalendarDate),
  visitors: Schema.Int,
  /** How many customers they have brought. */
  customers: Schema.Int,
  ...balance,
  /** Where they have commission sent, or nothing if they have named no account or commission only becomes credit. */
  account: Schema.NullOr(
    Schema.Struct({
      ...AccountEnding.fields,
      /** Whether a file with SEPA transfers can hold it, as it is an IBAN, the money is euros, and yours has an IBAN too. */
      isSepa: Schema.Boolean,
    }),
  ),
  /** The taxes that come on top of what they are paid, or nothing if they get no invoices about it. */
  taxes: Schema.NullOr(Policy),
});
export type AffiliateEntry = typeof AffiliateEntry.Type;

/** An affiliate as staff see them. */
export const StaffAffiliateView = Schema.Struct({
  ...AffiliateEntry.fields,
  /** Whoever follows it and orders was brought by the affiliate. */
  link: Schema.URLFromString,
  /** What was agreed with them, or else what affiliates earn in general. */
  ...AffiliateTerms.fields,
  /** Whether that was agreed with them, and so holds for every product. */
  isAgreed: Schema.Boolean,
  /** What they will earn from later days on, the next one first. Without terms, it is what all others earn. */
  planned: Schema.Array(Schema.Struct({ startsOn: CalendarDate, terms: Schema.NullOr(AffiliateTerms) })),
  /** What affiliates earn with whom nothing was agreed. */
  usual: AffiliateTerms,
  /** Whether they can have it sent to a bank account, or nothing if that is as for all others. */
  toBank: Schema.NullOr(Schema.Boolean),
  /** What they have said to get invoices about their commission, or nothing if they get none. */
  billing: Schema.NullOr(SelfBilling),
  /** The next days on which more can be paid out, and how much that is by itself. */
  ahead: Schema.Array(Schema.Struct({ on: CalendarDate, amount: Money })),
  createdAt: Schema.DateTimeUtc,
});
export type StaffAffiliateView = typeof StaffAffiliateView.Type;

/** The customer who becomes an affiliate. */
export const NewAffiliate = Schema.Struct({ customerId: CustomerId });

/** Whether what can be paid out has reached the least that is. */
export const AffiliateStanding = Schema.Literals(["reached", "below"]);
export type AffiliateStanding = typeof AffiliateStanding.Type;

export const AffiliateFilter = Schema.Struct({
  /** Part of a code or of the name of a customer. */
  search: Schema.optionalKey(OptionalLine),
  standing: Schema.optionalKey(AffiliateStanding),
  ...inParts(AffiliateId),
});
export type AffiliateFilter = typeof AffiliateFilter.Type;

/** What an affiliate has with you: the code of their link, and what they earn. */
export const AffiliateChange = Schema.Struct({
  ...AffiliateChoice.fields,
  /** What you agree with them, which is the same for every product, or nothing if they earn what all others do. */
  terms: Schema.NullOr(AffiliateTerms),
  /**
   * The first day on which a payment earns that, today or later. What was to begin after it is dropped, and what was
   * earned before stays as it is.
   */
  startsOn: CalendarDate,
  /** Whether they can have their commission sent to a bank account, or nothing if that is as for all others. */
  toBank: Schema.NullOr(Schema.Boolean),
  /** Whether a mail tells them what they will earn, if that changes. */
  notify: Schema.Boolean,
});
export type AffiliateChange = typeof AffiliateChange.Type;

/** What all affiliates have earned, in one currency. */
export const AffiliateMoney = Schema.Struct({
  payable: Money,
  maturing: Money,
  /** What was paid out this year. */
  paidOut: Money,
  /** What those who were brought have paid this year for what they came for, in their currency. */
  brought: Money,
});
export type AffiliateMoney = typeof AffiliateMoney.Type;

/** The affiliates in figures. */
export const AffiliateFigures = Schema.Struct({
  /** Whether anybody can join, and earns anything. */
  isOn: Schema.Boolean,
  /** What affiliates earn with whom nothing else was agreed. */
  commission: Charge,
  minimum: Money,
  counts: Schema.Struct({ all: Schema.Int, reached: Schema.Int, below: Schema.Int }),
  money: Schema.Array(AffiliateMoney),
});
export type AffiliateFigures = typeof AffiliateFigures.Type;

/** Something that was bought through an affiliate, with what it has brought them. */
export const BroughtEntry = Schema.Struct({
  id: ReferralId,
  /** Who bought it, and what, unless it was erased with their account. */
  bought: Schema.NullOr(Schema.Struct({ customer: CustomerName, purchase: Purchase })),
  /** How many payments of it have earned something. */
  payments: Schema.Int,
  commission: Money,
  createdAt: Schema.DateTimeUtc,
});
export type BroughtEntry = typeof BroughtEntry.Type;

export const BroughtFilter = Schema.Struct(inParts(ReferralId));
export type BroughtFilter = typeof BroughtFilter.Type;

/**
 * How an affiliate gets their commission: as credit, on the bank account that they have named, or in another way that
 * you know.
 */
export const CommissionWay = Schema.Literals(["credit", "bank", "elsewhere"]);
export type CommissionWay = typeof CommissionWay.Type;

/** What one affiliate gets. */
export const CommissionPayout = Schema.Struct({ id: AffiliateId, amount: Positive, way: CommissionWay });
export type CommissionPayout = typeof CommissionPayout.Type;

/** Commission for several affiliates, which was paid at once. */
export const CommissionPayouts = Schema.Struct({
  payouts: Schema.Array(CommissionPayout).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(200),
    // Each affiliate once.
    Schema.makeFilter(
      (payouts) => Array.dedupe(Array.map(payouts, ({ id }) => id)).length === payouts.length,
      expects("unique"),
    ),
  ),
  /** What stands on the transfers, by which the affiliates find them. What only becomes credit needs none. */
  reference: OptionalLine,
  paidOn: CalendarDate,
}).check(
  Schema.makeFilter(
    ({ payouts, reference }) =>
      reference !== "" ||
      Array.every(payouts, ({ way }) => way === "credit") || {
        path: ["reference"],
        issue: new SchemaIssue.MissingKey(undefined),
      },
    { expected: "a reference", problem: { _tag: "Missing" } },
  ),
);
export type CommissionPayouts = typeof CommissionPayouts.Type;

/** What an affiliate gets for some commission: the taxes that they charge come on top. */
export const dueWith = (taxes: Policy | null, amount: Amount): Amount =>
  taxes === null ? amount : compute(taxes, [{ amount, taxable: true, taxClassId: null, tax: null }]).total;

/** Who is to get a transfer, for a file that the bank takes or a spreadsheet, and what it says. */
export const TransferFile = Schema.Struct({
  affiliates: some(AffiliateId),
  /** How much commission each of them gets, in the same order. The taxes that they charge come on top. */
  amounts: Schema.Array(Positive),
  /** What stands on the transfers. */
  reference: OptionalLine,
  /** The day on which the bank is to send them. */
  paidOn: CalendarDate,
}).check(
  Schema.makeFilter(({ affiliates, amounts }) => affiliates.length === amounts.length, {
    expected: "an amount for each affiliate",
  }),
);
export type TransferFile = typeof TransferFile.Type;

/** The columns of the table with what is to be sent. */
export const TransferColumn = Schema.Literals([
  "holder",
  "bankAccount",
  "bic",
  "amount",
  "currency",
  "day",
  "reference",
]);
export type TransferColumn = typeof TransferColumn.Type;
