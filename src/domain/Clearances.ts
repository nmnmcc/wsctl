/**
 * What the national systems for invoices are told of the documents of customers. In some countries an authority wants to
 * know each invoice, or an invoice is none before the authority has given it a number. What such a system is told follows
 * from the document as it was issued, which is kept here in the words of no country.
 */
import { Schema } from "effect";

import { Address, Whereabouts } from "./Address.ts";
import { Amount } from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { BankDetails, Category } from "./Electronic.ts";
import { ClearanceId } from "./Ids.ts";
import { Means, ModuleName } from "./Modules.ts";
import { Currency } from "./Money.ts";
import { Rate } from "./Rate.ts";
import { Line as Text } from "./Text.ts";
import { BillKind } from "./Vocabulary.ts";

/**
 * How far a document is: it waits to be told, the system works on it, or it has taken it or not. What was refused can be
 * told once more, which is another clearance of the same document.
 */
export const ClearanceState = Schema.Literals(["waiting", "sent", "accepted", "refused"]);
export type ClearanceState = typeof ClearanceState.Type;

/** What is not known of somebody is empty. */
const party = {
  /** The company, or the person. */
  name: Schema.String,
  taxId: Schema.String,
};

/** What a document charges for one thing. The amounts of a credit note have no sign, as they stand on it. */
const Line = Schema.Struct({
  description: Schema.String,
  /** The code of what it is in a list of goods and services. Empty if it has none. */
  code: Schema.String,
  /** The first and the last day that it pays for. */
  period: Schema.NullOr(Schema.Struct({ start: CalendarDate, end: CalendarDate })),
  /** Without the taxes. What is taken off is below zero. */
  net: Amount,
  category: Category,
  /** What each tax takes of it. Two of them are charged beside each other. */
  taxes: Schema.Array(Schema.Struct({ name: Schema.String, rate: Rate, amount: Amount })),
});

/** An invoice, a credit note or a debit note, with all that a system can ask of it. */
export const Document = Schema.Struct({
  kind: BillKind,
  number: Schema.String,
  issuedOn: CalendarDate,
  issuedAt: Schema.DateTimeUtc,
  /** A credit note is not paid by anybody. */
  dueOn: Schema.NullOr(CalendarDate),
  /** The invoice that a note corrects. */
  corrects: Schema.NullOr(Schema.Struct({ number: Schema.String, issuedOn: CalendarDate })),
  currency: Currency,
  /** What one unit of the currency is worth in that of the country, and the day whose rate that is. */
  exchange: Schema.Struct({ rate: Schema.Finite, on: CalendarDate }),
  seller: Schema.Struct({
    ...party,
    registration: Schema.String,
    address: Address,
    email: Schema.String,
    phone: Schema.String,
  }),
  buyer: Schema.Struct({
    ...party,
    /** Whether it is a company, by what the customer has said of themselves. */
    isCompany: Schema.Boolean,
    /** Whole, or no more than the country with an area of it. */
    address: Whereabouts,
    /** Where the buyer receives documents in the system, as they have said it. Empty if they have not. */
    receivesAt: Schema.String,
  }),
  lines: Schema.Array(Line).check(Schema.isMinLength(1)),
  /** With the taxes. */
  total: Amount,
  /** Whether the buyer owes the tax instead of the seller. */
  reverseCharge: Schema.Boolean,
  /** Why what is not taxed is not, in the words of the operator. */
  reason: Schema.String,
  /** What was paid before it was issued, by which way it is paid, and the account of the operator for transfers. */
  paid: Amount,
  means: Schema.NullOr(Means),
  account: Schema.NullOr(BankDetails),
  purchaseOrder: Schema.String,
  /** What the buyer wants to read on it to know what it is about. */
  reference: Schema.String,
  /** The notes of an invoice, or the reason of a correction. */
  note: Schema.String,
});
export type Document = typeof Document.Type;

/** What a system wants to have printed on a document, in the words that it prescribes. */
export const Mark = Schema.Struct({
  /** What a telephone reads, or nothing. */
  code: Schema.String,
  /** What stands above it and below it. */
  above: Schema.String,
  below: Schema.String,
  /** Whether it stands before everything else on the first page, or after the sums. */
  isOnTop: Schema.Boolean,
  /** What stands among the facts of the document, such as the number that the system gave it. */
  facts: Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
});
export type Mark = typeof Mark.Type;

/** What a system was told of a document, and what came of it. */
export const ClearanceView = Schema.Struct({
  id: ClearanceId,
  system: ModuleName,
  kind: BillKind,
  number: Schema.String,
  state: ClearanceState,
  /** Whether the customer may not have the document yet. */
  isHeld: Schema.Boolean,
  /** The last day on which the system may be told, if it says one. */
  until: Schema.NullOr(CalendarDate),
  /** By what the system knows the document since it has taken it. */
  registered: Schema.NullOr(Schema.String),
  /** Why the system has refused it, in its own words. Nothing for a note whose invoice it has refused. */
  detail: Schema.NullOr(Schema.String),
  /** Whether there is a file that was made for the system. */
  hasFile: Schema.Boolean,
  /** How many mails wait for it. */
  mails: Schema.Int,
  /** Whether staff can have it told again, or settle it by hand: nobody has done so since, and the system has not taken it. */
  isUnsettled: Schema.Boolean,
  orderedAt: Schema.DateTimeUtc,
  /** When the system has taken or refused it. */
  settledAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type ClearanceView = typeof ClearanceView.Type;

/** Under what a system knows a document that somebody has told it by another way. */
export const ClearedElsewhere = Schema.Struct({ registered: Text });
export type ClearedElsewhere = typeof ClearedElsewhere.Type;
