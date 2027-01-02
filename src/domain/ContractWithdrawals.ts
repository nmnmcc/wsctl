/**
 * The right of private customers to withdraw from a contract that they have made online, as the operator grants it: who
 * has it and for how long, what goes back of what they paid, and the statement with which they do it.
 */
import { Array, Option, pipe, Predicate, Schema, Struct } from "effect";

import * as Amount from "./Amount.ts";
import * as CalendarDate from "./CalendarDate.ts";
import type { Period } from "./Cycle.ts";
import { covers } from "./EuropeanUnion.ts";
import { ContractWithdrawalId, DomainId, ServiceId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { expects } from "./Problem.ts";
import * as Proration from "./Proration.ts";
import { Purchase } from "./Purchases.ts";
import { OrderName } from "./Reference.ts";
import { CountryCode, Email, HostName } from "./Text.ts";
import { FoundText, TranslatedNotes } from "./Translated.ts";
import { ContactPermission, type InvoiceItemKind, Withdrawable } from "./Vocabulary.ts";

/** Within so many days the law of the European Union wants what was paid to go back. */
export const refundDays = 14;

/** For how many days private customers in some countries can withdraw, and what they are told about it. */
export const WithdrawalRule = Schema.Struct({
  /** Among them can be the European Union, which stands for all of its members. */
  countries: Schema.UniqueArray(CountryCode).check(Schema.isMinLength(1), Schema.isMaxLength(250)),
  days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 365 })),
  /**
   * In the words of the operator, with the marks of Markdown. Where they say nothing, it is what the law of the European
   * Union proposes.
   */
  text: TranslatedNotes,
});
export type WithdrawalRule = typeof WithdrawalRule.Type;

const areApart = (rules: ReadonlyArray<Pick<WithdrawalRule, "countries">>): boolean => {
  const countries = Array.flatMap(rules, Struct.get("countries"));
  return Array.dedupe(countries).length === countries.length;
};

/** The rules of the operator, of which each country has one at most. */
export const WithdrawalRules = Schema.Array(WithdrawalRule).check(
  Schema.isMaxLength(50),
  Schema.makeFilter(areApart, expects("unique")),
);

/** What tells whether somebody buys for themselves, and by the law of which country. */
export interface Buyer {
  readonly country: CountryCode | null;
  readonly company: string;
  readonly taxId: string;
}

/** The rule for a customer. There is none for a company, nor where the operator grants nothing. */
export const ruleFor = <Rule extends Pick<WithdrawalRule, "countries">>(
  rules: ReadonlyArray<Rule>,
  { company, country, taxId }: Buyer,
): Rule | null =>
  company !== "" || taxId !== "" || Predicate.isNull(country)
    ? null
    : pipe(
        // One for a country alone comes before one for the whole Union.
        Array.findFirst(rules, ({ countries }) => Array.contains(countries, country)),
        Option.orElse(() => Array.findFirst(rules, ({ countries }) => covers(countries, country))),
        Option.getOrNull,
      );

/**
 * Whether what was ordered begins before the time to withdraw is over: the customer has asked for it and knows what
 * follows from that, it waits, it has waited until that was over, or it begins although nobody has asked the customer.
 */
export const Beginning = Schema.Literals(["asked", "later", "waited", "unasked"]);
export type Beginning = typeof Beginning.Type;

/**
 * The day on which something begins that was ordered and accepted, but waits until its customer cannot withdraw from it any
 * more, as they have not asked for it to begin earlier. Nothing if it does not wait for that.
 */
export const waitsUntil = Schema.NullOr(CalendarDate.CalendarDate);

/** The new domains that nobody registers or reserves before it begins, so that somebody else can take them meanwhile. */
const unreserved = Schema.Array(HostName);

/** What was granted with an order. It stays so whatever becomes of the rules. */
export const WithdrawalRight = Schema.Struct({
  days: Schema.Int,
  begins: Beginning,
  /**
   * For how many days it waits, from the day of the order to the one on which it begins. What was paid for lasts so many
   * days longer than its invoice says. It is known as soon as the order is accepted, and before that it is 0.
   */
  waited: Schema.Int,
  /** For how long one can withdraw as far as the order is for domains. */
  domains: Withdrawable,
});
export type WithdrawalRight = typeof WithdrawalRight.Type;

/** Whether customers pay for what they have had until they withdraw. Nobody pays for what they had not asked for by then. */
export const isCharged = ({ begins }: Pick<WithdrawalRight, "begins">): boolean =>
  begins === "asked" || begins === "waited";

/**
 * The last day on which one can withdraw. The day of the contract does not count, and a time that would end on a weekend
 * ends on the next Monday, as Regulation (EEC, Euratom) No 1182/71 has it.
 */
export const lastDayOf = (begun: CalendarDate.CalendarDate, days: number): CalendarDate.CalendarDate => {
  const last = CalendarDate.addDays(begun, days);
  const weekday = CalendarDate.weekday(last);
  return CalendarDate.addDays(last, weekday === 6 ? 2 : weekday === 0 ? 1 : 0);
};

/** The last day for an order. There is none before it was accepted, as there is no contract yet. */
export const untilOf = (
  { days }: Pick<WithdrawalRight, "days">,
  acceptedOn: CalendarDate.CalendarDate | null,
): CalendarDate.CalendarDate | null => (acceptedOn === null ? null : lastDayOf(acceptedOn, days));

/**
 * The day on which an order begins by itself that waits until its customer cannot withdraw any more. There is none if it
 * does not wait, or as long as nobody has accepted it.
 */
export const beginningOf = (
  right: Pick<WithdrawalRight, "begins" | "days">,
  acceptedOn: CalendarDate.CalendarDate | null,
): CalendarDate.CalendarDate | null => {
  const until = right.begins === "later" ? untilOf(right, acceptedOn) : null;
  return until === null ? null : CalendarDate.addDays(until, 1);
};

export const isOver = (
  right: Pick<WithdrawalRight, "days">,
  acceptedOn: CalendarDate.CalendarDate | null,
  today: CalendarDate.CalendarDate,
): boolean => {
  const until = untilOf(right, acceptedOn);
  return until !== null && CalendarDate.isAfter(today, until);
};

/**
 * The time that something new was paid for on an invoice. If its order has waited, the first one is later than its invoice
 * says, which counts from the day of the order.
 */
export const givenTime =
  (orderedOn: CalendarDate.CalendarDate, right: Pick<WithdrawalRight, "waited"> | null) =>
  ({ end, start }: Period): Period => {
    const waited = start > orderedOn ? 0 : (right?.waited ?? 0);
    return { start: CalendarDate.addDays(start, waited), end: CalendarDate.addDays(end, waited) };
  };

/** What was paid for on a line of an invoice, as far as nobody has taken it back. */
interface Line {
  readonly kind: InvoiceItemKind;
  readonly amount: Amount.Amount;
  /** The time that it is for. What is paid once has none. */
  readonly period: Period | null;
}

interface Use {
  /** The first day on which the customer had it. Nothing if it has not begun. */
  readonly begunOn: CalendarDate.CalendarDate | null;
  /** The day on which they withdraw, which is not charged any more. */
  readonly day: CalendarDate.CalendarDate;
  /** Whether what they have had until then is paid for. It is if they have asked for it to begin. */
  readonly isPaidFor: boolean;
}

/** What a day costs that was used is kept, and so is what was done once for a price of its own. */
const keptOf = ({ amount, kind, period }: Line, begunOn: CalendarDate.CalendarDate, day: CalendarDate.CalendarDate) => {
  if (kind === "setup" || kind === "usage") return amount;
  if (period === null) return Amount.zero;
  return Amount.subtract(Proration.since(amount, period, begunOn), Proration.since(amount, period, day));
};

/** What goes back of a line to somebody who withdraws. */
export const returnedOf = (line: Line, { begunOn, day, isPaidFor }: Use): Amount.Amount =>
  begunOn === null || !isPaidFor ? line.amount : Amount.subtract(line.amount, keptOf(line, begunOn, day));

/** What of a contract one can withdraw from by itself. A service goes with its add-ons, and a domain with its extras. */
export const ContractPartKind = Schema.Literals(["service", "change", "renewal", "domain", "domain_renewal"]);
export type ContractPartKind = typeof ContractPartKind.Type;

/**
 * Whether one can withdraw from a part: one can, it was carried out in full, the law gives no right for it, or it is not
 * there any more.
 */
export const ContractPartStanding = Schema.Literals(["open", "done", "exempt", "ended"]);
export type ContractPartStanding = typeof ContractPartStanding.Type;

const ContractPartId = Schema.Union([ServiceId, DomainId]);

/** Amounts are with taxes. */
export const ContractPart = Schema.Struct({
  id: ContractPartId,
  kind: ContractPartKind,
  what: Purchase,
  standing: ContractPartStanding,
  /** What was paid for it. Of an invoice that is not paid in full nobody can say what it was paid for. */
  paid: Money,
  /** What stays paid of that for setting it up, which was done in full at the start and has a price of its own. */
  setup: Money,
  /** What stays paid of it for the days until then, and for what was measured or is carried out already. */
  used: Money,
  /** What goes back. */
  refund: Money,
  /**
   * What somebody in the account needs beside `orders` to withdraw from it, as it ends or changes what runs. Its owner
   * needs nothing else.
   */
  needs: Schema.NullOr(ContactPermission),
});
export type ContractPart = typeof ContractPart.Type;

/** How what was paid goes back: as it came, unless that cannot be done from here. */
export const RefundWays = Schema.Struct({
  total: Money,
  /** Through the payment providers that have taken it. */
  provider: Money,
  /** What came by a transfer or in another way. It becomes credit, which can be sent to a bank account from there. */
  transfer: Money,
  /** What was paid with credit, which it is again. */
  credit: Money,
});
export type RefundWays = typeof RefundWays.Type;

/** What was said with a statement, which stays whatever becomes of the order. */
export const WithdrawalRecord = Schema.Struct({
  /** The number of the order. */
  order: Schema.String,
  /** In the language of the customer. */
  parts: Schema.Array(Schema.String),
  name: Schema.String,
  email: Email,
});
export type WithdrawalRecord = typeof WithdrawalRecord.Type;

/** A statement that was made. */
export const MadeWithdrawal = Schema.Struct({
  id: ContractWithdrawalId,
  /** The order, as long as it is there. */
  about: Schema.NullOr(OrderName),
  ...Struct.pick(WithdrawalRecord.fields, ["order", "parts"]),
  madeAt: Schema.DateTimeUtc,
  refund: Money,
  /** What of that came by a transfer. It is credit until somebody says to which bank account it is to go. */
  transfer: Money,
});
export type MadeWithdrawal = typeof MadeWithdrawal.Type;

/** What a customer can withdraw from in an order, and what goes back for what they have chosen of it. */
export const OrderWithdrawalView = Schema.Struct({
  order: OrderName,
  placedOn: CalendarDate.CalendarDate,
  /** The last day. Nothing before the order was accepted, as the time has not begun. */
  until: Schema.NullOr(CalendarDate.CalendarDate),
  isOver: Schema.Boolean,
  begins: Beginning,
  parts: Schema.Array(ContractPart),
  refund: RefundWays,
  /** Whose withdrawal it is. */
  name: Schema.String,
  /** Where the acknowledgement goes. */
  email: Email,
  /** What was said about it before, the latest first. */
  made: Schema.Array(MadeWithdrawal),
});
export type OrderWithdrawalView = typeof OrderWithdrawalView.Type;

/** What of an order somebody means to withdraw from. */
export const SomeParts = Schema.Struct({
  /** The IDs of the parts that are meant. Without them it is all that one can withdraw from. */
  parts: Schema.optionalKey(Schema.Array(ContractPartId)),
});
export type SomeParts = typeof SomeParts.Type;

/** The same for staff, who write down what has reached them in another way. */
export const NotedParts = Schema.Struct({
  ...SomeParts.fields,
  /** The day on which the customer has said it. Today if it is left out. */
  informedOn: Schema.optionalKey(CalendarDate.CalendarDate),
});
export type NotedParts = typeof NotedParts.Type;

/**
 * With which somebody withdraws from a contract. No reason is asked for, and no bank account: to say where money goes
 * takes more than to withdraw.
 */
export const WithdrawalStatement = Schema.Struct({
  parts: Schema.UniqueArray(ContractPartId).check(Schema.isMinLength(1)),
});
export type WithdrawalStatement = typeof WithdrawalStatement.Type;

/** A statement that has reached staff by letter, by mail or on the phone. */
export const NotedStatement = Schema.Struct({
  ...WithdrawalStatement.fields,
  /** The day on which the customer has sent it. What was used is charged until then. */
  informedOn: CalendarDate.CalendarDate,
});
export type NotedStatement = typeof NotedStatement.Type;

/**
 * Whether something in it costs a fee for the setup. That is done in full as soon as it begins, so whoever withdraws after
 * that does not get it back, and is told so before they ask for it to begin.
 */
const keepsSetup = Schema.Boolean;

/** An order from which its customer can still withdraw. */
export const OpenContract = Schema.Struct({
  order: OrderName,
  placedOn: CalendarDate.CalendarDate,
  /** The last day. Nothing before the order was accepted. */
  until: Schema.NullOr(CalendarDate.CalendarDate),
  begins: Beginning,
  /** The day on which it begins by itself, if it waits for that and was accepted. */
  beginsOn: waitsUntil,
  unreserved,
  /** What of it they can withdraw from. */
  parts: Schema.Array(Schema.Struct(Struct.pick(ContractPart.fields, ["id", "kind", "what"]))),
  keepsSetup,
});
export type OpenContract = typeof OpenContract.Type;

/** What the customer can withdraw from, and what they have withdrawn from. */
export const WithdrawalOverview = Schema.Struct({
  open: Schema.Array(OpenContract),
  made: Schema.Array(MadeWithdrawal),
  /** What of the credit they had paid with a transfer, and can still have sent to a bank account. */
  toBank: Money,
});
export type WithdrawalOverview = typeof WithdrawalOverview.Type;

/** What private customers in some countries are told of their right before they order. */
export const WithdrawalTerms = Schema.Struct({
  countries: Schema.Array(CountryCode),
  days: Schema.Int,
  text: FoundText,
});
export type WithdrawalTerms = typeof WithdrawalTerms.Type;

/** What somebody is told of the right to withdraw from what is in a cart. */
export const CartWithdrawal = Schema.Struct({
  /** For how many days they can withdraw. */
  days: Schema.Int,
  /**
   * Whether they are asked if it is to begin at once: that is for them to choose, it cannot wait and is not ordered
   * otherwise, or nobody asks, as it costs nothing.
   */
  begins: Schema.Literals(["choice", "must", "free"]),
  /** The first day on which it begins if they do not choose that it begins at once. Nothing if they cannot choose. */
  beginsOn: Schema.NullOr(CalendarDate.CalendarDate),
  unreserved,
  keepsSetup,
  /** What of it they cannot withdraw from. */
  exempt: Schema.Array(Schema.String),
});
export type CartWithdrawal = typeof CartWithdrawal.Type;
