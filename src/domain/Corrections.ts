/**
 * What corrects an invoice. Nothing on an invoice changes once it is issued:
 * a credit note takes something of it back, and a debit note adds to it.
 */
import { Array, Schema, Struct } from "effect";

import { orAllBut } from "./AllBut.ts";
import * as Amount from "./Amount.ts";
import { CalendarDate, Year } from "./CalendarDate.ts";
import { NoteCreditChange } from "./Credit.ts";
import { Format, Syntax } from "./Electronic.ts";
import { AdminId, CorrectionId, CustomerId, InvoiceId, InvoiceItemId, TransactionId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import { Party } from "./Party.ts";
import { PaidBy, PaymentView } from "./Payments.ts";
import { expects } from "./Problem.ts";
import { CustomerName, InvoiceName } from "./Reference.ts";
import * as Tax from "./Tax.ts";
import { CurrencyCode, Description, Line, OptionalLine } from "./Text.ts";
import { CorrectionKind } from "./Vocabulary.ts";

/** A credit note or debit note, with an amount in the currency of its invoice. The amounts of both are positive. */
export const CorrectionView = Schema.Struct({
  id: CorrectionId,
  kind: CorrectionKind,
  number: Schema.String,
  issuedOn: CalendarDate,
  reason: Schema.String,
  total: Amount.Amount,
});
export type CorrectionView = typeof CorrectionView.Type;

/** What became of a credit note or debit note. */
export const CorrectionResult = Schema.TaggedUnion({
  /** Less has to be paid for the invoice. */
  Deducted: {},
  /** Nothing is left of the invoice, for which nobody has paid. */
  Cancelled: {},
  /** Another invoice took the place of the one that it took back. */
  Replaced: { by: InvoiceName },
  /** What was paid became credit of the account. */
  Credited: {},
  /** What was paid went back in the way in which it was paid. */
  Refunded: {},
  /** What a debit note added is paid with its invoice. */
  Paid: {},
  /** It is still to be paid. */
  Unpaid: {},
});
export type CorrectionResult = typeof CorrectionResult.Type;

/** A credit note or debit note among those of all customers. */
export const StaffCorrectionEntry = Schema.Struct({
  ...Struct.omit(CorrectionView.fields, ["total"]),
  /** What it does to what there is to pay: a credit note takes from it, so that its amount is negative. */
  amount: Money,
  /** The invoice that it corrects. */
  invoice: Schema.Struct({ id: InvoiceId, number: Schema.String }),
  customer: CustomerName,
  /** The administrator who issued it. Nobody if wsctl did, by itself or for what the customer has done. */
  admin: Schema.NullOr(Schema.String),
  result: CorrectionResult,
});
export type StaffCorrectionEntry = typeof StaffCorrectionEntry.Type;

/** What a customer finds in the list of what changed after an invoice: notes, and money that went back without one. */
export const OwnCorrectionKind = Schema.Literals([...CorrectionKind.literals, "refund"]);
export type OwnCorrectionKind = typeof OwnCorrectionKind.Type;

/** Where that went what was taken back. */
export const Destination = Schema.TaggedUnion({
  /** Less has to be paid for the invoice. */
  Invoice: {},
  /** It is credit of the account. */
  Credit: {},
  /** The money went back in the way in which it was paid. */
  Refund: Struct.pick(PaymentView.fields, ["gateway", "method"]),
});
export type Destination = typeof Destination.Type;

/** The same without the way in which money went back. */
export const DestinationKind = Schema.Literals(["Invoice", "Credit", "Refund"]);
export type DestinationKind = typeof DestinationKind.Type;

export const OwnCorrectionEntry = Schema.Struct({
  id: Schema.Union([CorrectionId, TransactionId]),
  kind: OwnCorrectionKind,
  /** The number of the note, or what the payment provider calls the refund. */
  number: Schema.String,
  issuedOn: CalendarDate,
  /** The invoice that it is about. A refund of money that no invoice got is about none. */
  invoice: Schema.NullOr(InvoiceName),
  /** Empty if nobody gave one. */
  reason: Schema.String,
  /** What was given back is negative, and what a debit note adds is not. A refund is without what a note tells of it. */
  amount: Money,
  /** Nothing for a debit note, which is paid with its invoice. */
  destination: Schema.NullOr(Destination),
});
export type OwnCorrectionEntry = typeof OwnCorrectionEntry.Type;

export const OwnCorrectionSelection = Schema.Struct({
  kind: Schema.optionalKey(OwnCorrectionKind),
  /** Where the money went. A debit note has none, and is in none of them. */
  destination: Schema.optionalKey(DestinationKind),
  /** A part of a number, or of the number of the invoice. */
  search: Schema.optionalKey(OptionalLine),
  /** The year in which it was issued. */
  year: Schema.optionalKey(Year),
});
export type OwnCorrectionSelection = typeof OwnCorrectionSelection.Type;

export const OwnCorrectionFilter = Schema.Struct({
  ...OwnCorrectionSelection.fields,
  ...inParts(OwnCorrectionEntry.fields.id),
});
export type OwnCorrectionFilter = typeof OwnCorrectionFilter.Type;

/** What the documents of this year come to, and the years to choose from. */
export const OwnCorrectionSummary = Schema.Struct({
  credited: Money,
  added: Money,
  /** The money that went back, with a credit note or without. */
  refunded: Money,
  /** How many notes and refunds there are of this year. */
  documents: Schema.Int,
  /** The years in which there is something, the latest first. */
  years: Schema.Array(Year),
});
export type OwnCorrectionSummary = typeof OwnCorrectionSummary.Type;

/** The columns of the list as a file. */
export const OwnCorrectionColumn = Schema.Literals([
  "issuedOn",
  "kind",
  "number",
  "invoice",
  "reason",
  "destination",
  "amount",
]);
export type OwnCorrectionColumn = typeof OwnCorrectionColumn.Type;

/** What a part of an invoice came to before a note, and what it comes to since. */
const Changed = Schema.Struct({ was: Amount.Amount, now: Amount.Amount });

/** A credit note or debit note with its lines, and what it changed about its invoice. */
export const OwnCorrectionView = Schema.Struct({
  ...OwnCorrectionEntry.fields,
  id: CorrectionId,
  kind: CorrectionKind,
  /** Each with what it takes from the invoice or adds to it, as `amount` does for all of them. */
  lines: Schema.Array(Schema.Struct({ description: Schema.String, amount: Amount.Amount })),
  subtotal: Changed,
  taxes: Schema.Array(Schema.Struct({ ...Changed.fields, name: Schema.String, rate: Tax.Charged.fields.rate })),
  total: Changed,
  /** Whom the invoice names, as they were when it was issued. */
  seller: Party,
  buyer: Party,
  /** The format of its e-invoice, if there is one. */
  einvoice: Schema.NullOr(Format),
  /** The syntaxes in which there is a file of it. */
  syntaxes: Schema.Array(Syntax),
  /** Whether its customer has to wait for the document until a national system for invoices has taken it. */
  isHeld: Schema.Boolean,
  /** What became of the credit that it gave, the first change before the others. */
  uses: Schema.Array(NoteCreditChange),
  /** What of that can go back now to what the invoice was paid with. Nothing if that cannot be. */
  back: Schema.NullOr(Schema.Struct({ amount: Money, ways: Schema.Array(PaidBy) })),
  /** What is on its way there. */
  underWay: Schema.NullOr(Money),
});
export type OwnCorrectionView = typeof OwnCorrectionView.Type;

/** Which notes staff look for among those of all customers. */
export const StaffCorrectionSelection = Schema.Struct({
  kind: Schema.optionalKey(orAllBut(CorrectionKind)),
  /** Part of its number or reason, of the number of its invoice, or of the name of the customer. */
  search: Schema.optionalKey(OptionalLine),
  /** The year in which it was issued. */
  year: Schema.optionalKey(orAllBut(Year)),
  /** Who issued it: an administrator, or wsctl by itself. */
  issuer: Schema.optionalKey(orAllBut(Schema.Union([Schema.Literal("system"), AdminId]))),
  currency: Schema.optionalKey(orAllBut(CurrencyCode)),
  customerId: Schema.optionalKey(CustomerId),
});
export type StaffCorrectionSelection = typeof StaffCorrectionSelection.Type;

export const StaffCorrectionFilter = Schema.Struct({
  ...StaffCorrectionSelection.fields,
  ...inParts(CorrectionId),
});
export type StaffCorrectionFilter = typeof StaffCorrectionFilter.Type;

export const CorrectionSummaryFilter = Schema.Struct(Struct.pick(StaffCorrectionSelection.fields, ["customerId"]));
export type CorrectionSummaryFilter = typeof CorrectionSummaryFilter.Type;

/** How many notes there are of each kind, and by what they can be narrowed down. */
export const CorrectionSummary = Schema.Struct({
  all: Schema.Int,
  credit_note: Schema.Int,
  debit_note: Schema.Int,
  /** The years in which there is one, the latest first. */
  years: Schema.Array(Year),
  /** The administrators who have issued one, by their names. */
  issuers: Schema.Array(Schema.Struct({ id: AdminId, name: Schema.String })),
});
export type CorrectionSummary = typeof CorrectionSummary.Type;

/**
 * What becomes of the time that lines were for if they are taken back whole:
 * the customer has it without paying, or it is invoiced again, though not
 * before a service or domain is set up. Nothing if they are for no time.
 */
export const TimeLeft = Schema.NullOr(Schema.Literals(["waived", "rebilled"]));
export type TimeLeft = typeof TimeLeft.Type;

const distinct = Schema.makeFilter(
  (lines: ReadonlyArray<{ readonly id: string }>) =>
    Array.dedupe(Array.map(lines, Struct.get("id"))).length === lines.length,
  expects("unique"),
);

/** What of a line no credit note took back. */
export const restOf = ({
  amount,
  credited,
}: {
  readonly amount: Amount.Amount;
  readonly credited: Amount.Amount;
}): Amount.Amount => Amount.subtract(amount, credited);

/** What staff take back of the lines of an invoice. */
export const CreditNoteInput = Schema.Struct({
  /** How much of each line, with the sign that the line has. */
  lines: Schema.Array(Schema.Struct({ id: InvoiceItemId, amount: Amount.NotZero })).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(200),
    distinct,
  ),
  /** Is printed on the note. */
  reason: Line,
  time: TimeLeft,
  /** Whether the customer gets the note by mail. */
  notify: Schema.Boolean,
});
export type CreditNoteInput = typeof CreditNoteInput.Type;

/** What staff add to an invoice. */
export const DebitNoteInput = Schema.Struct({
  lines: Schema.Array(
    Schema.Struct({ description: Description, amount: Amount.Positive, ...Tax.Taxable.fields }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  reason: Line,
  /** The day until which the customer has time to pay what is open then. */
  due: CalendarDate,
  notify: Schema.Boolean,
});
export type DebitNoteInput = typeof DebitNoteInput.Type;

type Kept = Tax.Totals & { readonly kind: CorrectionKind };

/** What an invoice comes to after everything that corrects it. */
export const corrected = (invoice: Tax.Totals, corrections: ReadonlyArray<Kept>): Tax.Totals =>
  Array.reduce(corrections, Struct.pick(invoice, ["subtotal", "charges", "total"]), (totals, correction) => {
    const isAdded = correction.kind === "debit_note";
    const [amounts, charges] = isAdded ? [Amount.sum, Tax.sum] : [Amount.subtract, Tax.less];
    return {
      subtotal: amounts(totals.subtotal, correction.subtotal),
      charges: charges(totals.charges, correction.charges),
      total: amounts(totals.total, correction.total),
    };
  });

/**
 * What a credit note over some lines comes to. Its taxes are those left on the
 * invoice less those of the lines that it leaves. Taxes rounded on the taken
 * lines alone would not add up to those of the invoice, and could leave more
 * tax than what is left costs, or tax on lines that are not taxed.
 */
export const creditOf = (
  policy: Tax.Policy,
  left: Tax.Totals,
  taken: ReadonlyArray<Tax.Settled>,
  kept: ReadonlyArray<Tax.Settled>,
): Tax.Totals => {
  const { subtotal, total } = Tax.compute(policy, taken);
  // A note for an amount spreads the taxes otherwise, so what is left may differ from them by what was rounded. A note
  // takes back no less tax than nothing, and none that its lines do not cost.
  const back = Array.map(Tax.less(left.charges, Tax.compute(policy, kept).charges), ({ amount, base, ...charge }) => ({
    ...charge,
    base: Amount.max(Amount.zero, base),
    amount: Amount.max(Amount.zero, amount),
  }));
  const [, within] = Array.mapAccum(back, Amount.max(Amount.zero, total), (rest, charge) => {
    const amount = Amount.min(charge.amount, rest);
    return [Amount.subtract(rest, amount), { ...charge, amount }];
  });
  const charges = Array.filter(policy.inclusive ? within : back, ({ amount, base }) => amount > 0 || base > 0);
  const taxes = Tax.taxesOf({ charges });
  return policy.inclusive
    ? { subtotal: Amount.subtract(total, taxes), charges, total }
    : { subtotal, charges, total: Amount.sum(subtotal, taxes) };
};

/**
 * The credit note for an amount that is paid back: the same part of the taxes
 * and of each line. What is left of the lines has to come to what is left of
 * the invoice, and the amount to less than that.
 */
export const creditFor = (
  amount: Amount.Amount,
  left: Tax.Totals,
  inclusive: boolean,
  lines: ReadonlyArray<Amount.Amount>,
): { readonly totals: Tax.Totals; readonly lines: ReadonlyArray<Amount.Amount> } => {
  // All taxes are rounded as one, as each for itself could come to more than the amount.
  const allTaxes = Tax.taxesOf(left);
  const parts = Amount.shares(
    Amount.scale(allTaxes, amount, left.total),
    Array.map(left.charges, Struct.get("amount")),
    allTaxes,
  );
  // Two halves of one rate stay the same, and what cannot be halved is taken from the net amount, as long as there is one.
  const alike = Array.map(left.charges, (charge) =>
    Array.reduce(Array.zip(left.charges, parts), charge.amount, (least, [other, part]) =>
      other.rate === charge.rate && other.base === charge.base && other.amount === charge.amount
        ? Amount.min(least, part)
        : least,
    ),
  );
  const hasRoom = Amount.subtract(amount, Amount.sumAll(alike)) <= left.subtotal;
  const charges = Array.zipWith(left.charges, hasRoom ? alike : parts, (charge, part) => ({
    ...charge,
    base: Amount.scale(charge.base, amount, left.total),
    amount: part,
  }));
  const subtotal = Amount.subtract(amount, Tax.taxesOf({ charges }));
  const [taken, whole] = inclusive ? [amount, left.total] : [subtotal, left.subtotal];
  return { totals: { subtotal, charges, total: amount }, lines: Amount.shares(taken, lines, whole) };
};
