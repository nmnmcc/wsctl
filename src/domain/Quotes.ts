/** Quotes: offers with lines of their own, to customers and to people who are not customers yet. */
import { Array, Predicate, Schema, Struct } from "effect";

import { Whereabouts } from "./Address.ts";
import { orAllBut } from "./AllBut.ts";
import * as Amount from "./Amount.ts";
import { addDays, CalendarDate, Year } from "./CalendarDate.ts";
import { CartDomain, CartProduct, Nameservers } from "./Cart.ts";
import { CartWithdrawal } from "./ContractWithdrawals.ts";
import { Printed } from "./CustomFields.ts";
import { Cycle } from "./Cycle.ts";
import { AdminId, CustomerId, ProductId, QuoteFileId, QuoteId, QuoteMessageId, ServiceId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Currency, Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import { Party } from "./Party.ts";
import * as Rate from "./Rate.ts";
import { CustomerName, InvoiceMention, OrderName, ServiceName } from "./Reference.ts";
import { Registrant } from "./Registrant.ts";
import { SshKey } from "./SshKey.ts";
import { Scan } from "./StoredFile.ts";
import * as Tax from "./Tax.ts";
import { fitsAddress } from "./TaxId.ts";
import { AcceptedTerms, AcceptingTerms } from "./TermsOfService.ts";
import { Body, CurrencyCode, Email, HostName, Line, Notes, OptionalCode, OptionalLine } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";
import { ServiceChange } from "./Upgrades.ts";
import { AcceptanceWay, QuoteStage } from "./Vocabulary.ts";

/**
 * What a customer would order with a quote that they have made of a cart: all that was filled in beside what its lines
 * say. Whoever accepts the quote has it ordered as it stands here.
 */
export const QuotedOrder = Schema.Struct({
  products: Schema.Array(
    Schema.Struct({
      ...Struct.pick(CartProduct.fields, ["domain"]),
      name: TranslatedLine,
      /** The key that gets into it, if it is a server and one was named. */
      sshKey: Schema.NullOr(SshKey),
      /** What was answered to its custom fields. */
      answers: Schema.Array(Printed),
    }),
  ),
  domains: Schema.Array(
    Schema.Struct({
      ...Struct.pick(CartDomain.fields, ["kind", "language", "name"]),
      /**
       * Whether its transfer code is held with the order. Nobody is shown which one, as it would let them move the domain.
       * Nothing if the domain is registered.
       */
      hasTransferCode: Schema.NullOr(Schema.Boolean),
      /** The name servers that it gets, if they are other ones than the usual. */
      nameservers: Nameservers,
      /** What is answered to its registry. */
      answers: Schema.Array(Printed),
    }),
  ),
  /** For whom the domains are registered, if that is somebody else than whoever has the account. */
  registrant: Schema.NullOr(Registrant),
  /** The address of the registrant, line by line as it is written there, without the country. */
  postal: Schema.Array(Schema.String),
  /** What the customer has to say to staff with it. */
  notes: Notes,
  /** The code of the affiliate who brought the customer. */
  referrer: Schema.NullOr(Line),
});
export type QuotedOrder = typeof QuotedOrder.Type;

/** Someone without an account. */
export const Prospect = Schema.Struct({
  name: Line,
  company: OptionalLine,
  email: Email,
  /** Where they are. What a quote comes to is a promise, so the country that decides about its taxes is always known. */
  address: Whereabouts,
  taxId: OptionalCode,
  language: Language,
});
export type Prospect = typeof Prospect.Type;

/** A product of the catalogue that a line sells. As many services are set up as the line says, once it is paid as its product wants. */
export const QuotedProduct = Schema.Struct({
  productId: ProductId,
  cycle: Cycle,
  /** What it is set up for. Where a product needs one and has none, it waits until staff have named it. */
  domain: Schema.NullOr(HostName),
});
export type QuotedProduct = typeof QuotedProduct.Type;

export const QuoteLine = Schema.Struct({
  description: Line,
  /** Says more about it on the quote. An invoice has only the description. */
  details: Notes.check(Schema.isMaxLength(1000)),
  quantity: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100_000 })),
  unitPrice: Amount.Price,
  discount: Rate.Share,
  ...Tax.Taxable.fields,
  /**
   * Whether it is what the change of a service costs that the quote offers. Such a quote has one of these lines, and every
   * other quote has none.
   */
  isChange: Schema.optionalKey(Schema.Boolean),
  /**
   * What is ordered with it once the quote is accepted. It renews at the price of one before the discount. A line without a
   * product is only billed.
   */
  product: Schema.optionalKey(Schema.NullOr(QuotedProduct)),
});
export type QuoteLine = typeof QuoteLine.Type;

/** What a line costs after its discount. */
export const amountOf = ({
  discount,
  quantity,
  unitPrice,
}: Pick<QuoteLine, "discount" | "quantity" | "unitPrice">): Amount.Amount => {
  const full = Amount.times(unitPrice, quantity);
  return Amount.subtract(full, Rate.of(full, discount));
};

/** The part that is due as soon as a quote is accepted. The rest gets an invoice of its own. */
export const Deposit = Schema.Struct({
  share: Rate.Share.check(Schema.isBetween({ minimum: 1, maximum: Rate.whole - 1 })),
  /** How many days after the deposit the rest is due. */
  restAfter: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3650 })),
});
export type Deposit = typeof Deposit.Type;

/** What is due at once and what is due later, if a deposit is asked for. */
export const DividedDeposit = Schema.NullOr(
  Schema.Struct({ ...Deposit.fields, now: Amount.Amount, rest: Amount.Amount }),
);

/** Divides each line, so that the deposit and the rest are together what it costs. */
export const divided = <One extends Pick<Tax.Line, "amount">>(lines: ReadonlyArray<One>, { share }: Deposit) => ({
  now: Array.map(lines, (line) => ({ ...line, amount: Rate.of(line.amount, share) })),
  rest: Array.map(lines, (line) => ({
    ...line,
    amount: Amount.subtract(line.amount, Rate.of(line.amount, share)),
  })),
});

/** One of the steps in which the work is done that a quote offers. */
export const QuoteStep = Schema.Struct({
  name: Line,
  /** What it begins with, such as the payment or the step before it. */
  begins: OptionalLine,
  /** For how long it goes on. */
  takes: OptionalLine,
});
export type QuoteStep = typeof QuoteStep.Type;

/** When whoever has got a quote is reminded that it ends, as long as they have not answered it. */
export const QuoteReminder = Schema.Struct({
  /** How many days before the last one they are reminded first. */
  days: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3650 })),
  /** How often, with as many days before each. */
  times: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 })),
});
export type QuoteReminder = typeof QuoteReminder.Type;

/** The days on which they are reminded, the first one first. There are fewer if the days are not enough for all. */
export const remindersOf = (validUntil: CalendarDate, { days, times }: QuoteReminder): ReadonlyArray<CalendarDate> =>
  Array.dedupe(Array.makeBy(times, (index) => addDays(validUntil, Math.floor((index * days) / times) - days)));

/** For how many days a quote is valid if nobody says otherwise. */
export const usualDays = 30;

export const QuoteInput = Schema.Struct({
  recipient: Schema.TaggedUnion({
    Customer: { id: CustomerId },
    /** Amounts for a customer are in the currency of the account. */
    Prospect: { prospect: Prospect.check(fitsAddress), currency: CurrencyCode },
  }),
  subject: Line,
  /** The last day on which it can be accepted. */
  validUntil: CalendarDate,
  /** The proposal in words, above the lines. */
  introduction: Notes,
  lines: Schema.Array(QuoteLine).check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  deposit: Schema.NullOr(Deposit),
  /** In which steps the work is done, the first one first. None if there is nothing to say about it. */
  steps: Schema.Array(QuoteStep).check(Schema.isMaxLength(50)),
  /** Are printed below the lines. */
  notes: Notes,
  /** Are for nobody but the staff. */
  staffNotes: Notes,
  /** When its reader is reminded of it, or `null` for never. Without this it is as the settings have it for new quotes. */
  reminder: Schema.optionalKey(Schema.NullOr(QuoteReminder)),
});
export type QuoteInput = typeof QuoteInput.Type;

/** What is done before a quote is sent. */
export const QuoteDelivery = Schema.Struct({
  /** What it says from now on, if it changes first. */
  edit: Schema.optionalKey(QuoteInput),
});
export type QuoteDelivery = typeof QuoteDelivery.Type;

/** Another plan, term or other options that a quote is to offer for a service. */
export const QuotedChange = Schema.Struct({ serviceId: ServiceId, ...ServiceChange.fields });
export type QuotedChange = typeof QuotedChange.Type;

/** Which version of a quote its reader accepts. One that has changed since has to be read again. */
export const QuoteRead = Schema.Struct({ version: Schema.Int });
export type QuoteRead = typeof QuoteRead.Type;

/** How a customer accepts a quote. */
export const OwnQuoteAcceptance = Schema.Struct({
  ...QuoteRead.fields,
  /** The number of the customer's own order, which the invoices then name. */
  purchaseOrder: OptionalCode,
  /**
   * What a private customer who can withdraw from the contract asks for with an order or a change that comes of the quote,
   * as when they order it themselves.
   */
  beginsAtOnce: Schema.optionalKey(Schema.Boolean),
  total: Tax.ToldTotal,
  ...AcceptingTerms,
});
export type OwnQuoteAcceptance = typeof OwnQuoteAcceptance.Type;

/** What staff write down of a customer who has accepted a quote elsewhere than on its page. It is for staff alone. */
export const ToldAcceptance = Schema.Struct({
  way: AcceptanceWay,
  /** Who has said so for the customer. */
  name: Line,
  on: CalendarDate,
  note: Notes,
});
export type ToldAcceptance = typeof ToldAcceptance.Type;

/** How a quote is accepted for its recipient, who gets an account with that if they have none. */
export const QuoteAcceptance = Schema.Struct({
  ...OwnQuoteAcceptance.fields,
  /**
   * Whether that account may belong to somebody who signs in with the address already. Without this it is refused then.
   */
  isKnown: Schema.optionalKey(Schema.Boolean),
  told: ToldAcceptance,
  /** The day by which its invoice is to be paid, or that for the deposit. Without one, it is the usual day. */
  due: Schema.NullOr(CalendarDate),
  /** Whether the customer gets a mail about what is to be paid now. */
  notify: Schema.Boolean,
});
export type QuoteAcceptance = typeof QuoteAcceptance.Type;

/** What staff note about a quote that was sent and is not accepted. */
export const QuoteSetback = Schema.Struct({
  stage: QuoteStage.pick(["on_hold", "lost", "withdrawn"]),
  /** Why it is so, for staff alone. */
  reason: OptionalLine,
});
export type QuoteSetback = typeof QuoteSetback.Type;

/** What a customer wants of a quote besides an answer. */
export const QuoteWish = Schema.TaggedUnion({
  /** Another quantity of one of its lines, or the work on a certain day. */
  Change: { description: Schema.String, quantity: Schema.Int, on: Schema.NullOr(CalendarDate) },
  /** The same offer once more, as it can no longer be accepted. */
  Again: {},
});
export type QuoteWish = typeof QuoteWish.Type;

/** What staff keep about a quote for themselves. */
export const QuoteNote = Schema.Struct({ staffNotes: Notes });
export type QuoteNote = typeof QuoteNote.Type;

export const QuoteMessageInput = Schema.Struct({ message: Body });
export type QuoteMessageInput = typeof QuoteMessageInput.Type;

/** What a customer wants to have changed. Until staff change the quote it can be accepted as it is. */
export const QuoteChange = Schema.Struct({
  ...QuoteRead.fields,
  /** The place of the line among the others, the first of which is 0. */
  line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  quantity: QuoteLine.fields.quantity,
  /** When the work shall be done. */
  on: Schema.NullOr(CalendarDate),
  message: Body,
});
export type QuoteChange = typeof QuoteChange.Type;

export const QuoteFileView = Schema.Struct({ id: QuoteFileId, name: Schema.String, size: Schema.Int, scan: Scan });

/** What one side has written to the other about a quote. */
export const QuoteMessageView = Schema.Struct({
  id: QuoteMessageId,
  /** Whether the operator has written it, and not the customer. */
  isStaff: Schema.Boolean,
  /** Who has written it, unless they are gone. */
  name: Schema.NullOr(Schema.String),
  wish: Schema.NullOr(QuoteWish),
  message: Schema.String,
  files: Schema.Array(QuoteFileView),
  createdAt: Schema.DateTimeUtc,
});
export type QuoteMessageView = typeof QuoteMessageView.Type;

/** A line in a list of quotes. */
export const QuoteEntry = Schema.Struct({
  id: QuoteId,
  number: Schema.String,
  subject: Schema.String,
  stage: QuoteStage,
  validUntil: CalendarDate,
  /** Whether the last day has passed. */
  isExpired: Schema.Boolean,
  /** When it was sent for the last time. */
  sentOn: Schema.NullOr(CalendarDate),
  /** Whether the customer waits for an answer to what they have written about it. */
  isAsked: Schema.Boolean,
});
export type QuoteEntry = typeof QuoteEntry.Type;

/** A line in the list of a customer's quotes. */
export const OwnQuoteEntry = Schema.Struct({
  ...QuoteEntry.fields,
  /** With the taxes of today, or with those of its invoices. */
  total: Money,
  /** What it has become, the one that is due first before the other. */
  invoices: Schema.Array(InvoiceMention),
});
export type OwnQuoteEntry = typeof OwnQuoteEntry.Type;

/** A quote as its reader sees it. Its taxes are those of today until it becomes an invoice. */
export const QuoteView = Schema.Struct({
  ...QuoteEntry.fields,
  /** Goes up with each change of the quote. Whoever accepts it says which one they have read. */
  version: Schema.Int,
  createdOn: CalendarDate,
  /** The administrator who has sent it. */
  contact: Schema.NullOr(Schema.String),
  /** Who offers it. */
  seller: Party,
  /** Whom it is for. */
  buyer: Party,
  introduction: Schema.String,
  notes: Schema.String,
  currency: Currency,
  lines: Schema.Array(
    Schema.Struct({
      ...Struct.omit(QuoteLine.fields, ["taxClassId"]),
      product: Schema.NullOr(QuotedProduct),
      description: Schema.String,
      details: Schema.String,
      /** Is negative where a promotion takes something off. */
      unitPrice: Amount.Amount,
      amount: Amount.Amount,
      /** The rate of all taxes on it, if the lines of the quote have different ones. */
      taxRate: Schema.NullOr(Rate.Rate),
      /** What each further period costs of all that it sells. Nothing if it sells nothing that renews. */
      renewal: Schema.NullOr(Amount.Amount),
    }),
  ),
  /** Less the taxes, if the prices contain them. */
  subtotal: Amount.Amount,
  taxes: Schema.Array(Tax.Charged),
  taxInclusive: Schema.Boolean,
  total: Amount.Amount,
  /** Whether that will rather be another amount, as a service computes the taxes and the exact address is not known. */
  isEstimate: Schema.Boolean,
  deposit: DividedDeposit,
  /** The day on which its invoice is due if it is accepted now, or that for the deposit. */
  dueOn: CalendarDate,
  steps: Schema.Array(QuoteStep),
  /** What it has become, the one that is due first before the other. */
  invoices: Schema.Array(InvoiceMention),
  /** What is ordered once it is accepted, if the customer has made it of a cart. */
  order: Schema.NullOr(QuotedOrder),
  /** What private customers are told of their right to withdraw from what is ordered once they accept it. */
  withdrawal: Schema.NullOr(CartWithdrawal),
  /** What both sides have written about it, the first one first. */
  messages: Schema.Array(QuoteMessageView),
  /** The terms of service that were accepted with it. Nothing if staff have accepted it, or if there were none. */
  acceptedTerms: Schema.NullOr(AcceptedTerms),
});
export type QuoteView = typeof QuoteView.Type;

/** Whether something new is ordered as soon as it is accepted, which only somebody accepts who may order. */
export const placesOrder = ({ lines, order }: Pick<QuoteView, "lines" | "order">): boolean =>
  order !== null || Array.some(lines, ({ product }) => Predicate.isNotNullish(product));

const Recipient = Schema.TaggedUnion({ Customer: CustomerName.fields, Prospect: { prospect: Prospect } });

/** How a quote gets on with its reader. */
const reading = {
  /**
   * How often its reader has opened it on the pages, where the same person counts once an hour. Nobody knows how often
   * somebody opens the file that came with the mail.
   */
  openings: Schema.Int,
  openedAt: Schema.NullOr(Schema.DateTimeUtc),
  /**
   * The day on which its reader is reminded the next time that it ends, which for a draft is so once it is sent today.
   * Nothing if they were already, or are not to be.
   */
  remindOn: Schema.NullOr(CalendarDate),
};

/** A line in the list of quotes that staff see. */
export const StaffQuoteEntry = Schema.Struct({
  ...QuoteEntry.fields,
  ...reading,
  recipient: Recipient,
  /** With the taxes of today, or with those of its invoices. */
  total: Money,
});
export type StaffQuoteEntry = typeof StaffQuoteEntry.Type;

/** A quote as staff see it. */
export const StaffQuoteView = Schema.Struct({
  ...Struct.omit(QuoteView.fields, ["withdrawal"]),
  ...reading,
  lines: Schema.Array(
    Schema.Struct({ ...QuoteView.fields.lines.value.fields, taxClassId: QuoteLine.fields.taxClassId }),
  ),
  /** The day on which its invoice is due if it is accepted now and staff name no other. Without an account there is none. */
  dueOn: Schema.NullOr(CalendarDate),
  recipient: Recipient,
  staffNotes: Schema.String,
  reminder: Schema.NullOr(QuoteReminder),
  /** When staff have changed it for the last time. */
  writtenAt: Schema.DateTimeUtc,
  /** Why staff have closed it or put it on hold. Is empty if they have not said so, or if it is neither. */
  closedFor: Schema.String,
  /** What staff wrote down when they accepted it for the customer. Nothing if the customer did so. */
  told: Schema.NullOr(ToldAcceptance),
  /** The service that it changes once it is accepted and paid. It has none if it changes none, or if that is gone. */
  service: Schema.NullOr(ServiceName),
  /** The order that has come of it. */
  placed: Schema.NullOr(OrderName),
});
export type StaffQuoteView = typeof StaffQuoteView.Type;

const filter = {
  /** Part of a number or a subject. */
  search: Schema.optionalKey(OptionalLine),
  ...inParts(QuoteId),
};

/** What became of a quote for its customer, for whom one that waits for an answer is another one after its last day. */
export const OwnQuoteState = Schema.Literals([
  "open",
  "expired",
  ...QuoteStage.pick(["on_hold", "accepted", "lost", "withdrawn"]).literals,
]);
export type OwnQuoteState = typeof OwnQuoteState.Type;

export const OwnQuoteFilter = Schema.Struct({
  ...filter,
  state: Schema.optionalKey(OwnQuoteState),
  /** The year in which it was sent. */
  year: Schema.optionalKey(Year),
});
export type OwnQuoteFilter = typeof OwnQuoteFilter.Type;

/** By what the list of a customer's quotes can be narrowed down. */
export const OwnQuoteSummary = Schema.Struct({
  /** The years in which quotes were sent, the latest first. */
  years: Schema.Array(Year),
});
export type OwnQuoteSummary = typeof OwnQuoteSummary.Type;

export const StaffQuoteFilter = Schema.Struct({
  ...filter,
  stage: Schema.optionalKey(orAllBut(QuoteStage)),
  customerId: Schema.optionalKey(CustomerId),
  /** The administrator who has sent it. */
  senderId: Schema.optionalKey(orAllBut(AdminId)),
  /** The first day on which it may end. */
  endsFrom: Schema.optionalKey(CalendarDate),
  /** The last day on which it may end. */
  endsUntil: Schema.optionalKey(CalendarDate),
  /** The least that it may come to with the taxes of today, in `currency`. */
  totalFrom: Schema.optionalKey(Amount.Price),
  /** The most that it may come to with the taxes of today, in `currency`. */
  totalUntil: Schema.optionalKey(Amount.Price),
  /** Without this, amounts are in the currency of the operator. */
  currency: Schema.optionalKey(CurrencyCode),
});
export type StaffQuoteFilter = typeof StaffQuoteFilter.Type;

/** Which quotes a file has: all that match. */
export const QuoteSelection = Schema.Struct(Struct.omit(StaffQuoteFilter.fields, ["before", "limit"]));
export type QuoteSelection = typeof QuoteSelection.Type;

export const QuoteCountsFilter = Schema.Struct(Struct.omit(StaffQuoteFilter.fields, ["before", "limit", "stage"]));
export type QuoteCountsFilter = typeof QuoteCountsFilter.Type;

/** How many quotes match in each part of the list, whichever of them is shown. */
export const QuoteCounts = Schema.Struct({
  all: Schema.Int,
  draft: Schema.Int,
  delivered: Schema.Int,
  on_hold: Schema.Int,
  accepted: Schema.Int,
  lost: Schema.Int,
  withdrawn: Schema.Int,
});
export type QuoteCounts = typeof QuoteCounts.Type;
