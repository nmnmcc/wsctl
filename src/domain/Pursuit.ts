/**
 * What happens to an invoice that nobody pays, day by day, until it is paid or left alone. The daily work and whoever
 * tells what it will do ask here for the same days.
 */
import { Array, Option, Order, Predicate, Schema, Struct } from "effect";

import { addDays, addMonths, CalendarDate, max } from "./CalendarDate.ts";
import type { Renewed, Settings } from "./Settings.ts";

/** What wsctl does by itself, or what happens to that which an invoice is for. */
export const PursuitStep = Schema.Literals([
  "charge",
  "reminder",
  "notice",
  "late_fee",
  "suspension",
  "deletion_notice",
  "termination",
  "cancellation",
  "expiry",
]);
export type PursuitStep = typeof PursuitStep.Type;

/** What comes next, and on which day if nobody pays before. */
export const Pursuit = Schema.Struct({ step: PursuitStep, on: CalendarDate });
export type Pursuit = typeof Pursuit.Type;

/** The same with what everything begins with. */
export const FlowStep = Schema.Literals(["invoice", ...PursuitStep.literals]);
export type FlowStep = typeof FlowStep.Type;

/** A step, and how many days after the one on which the invoice is due. Of those before it the number is negative. */
export interface FlowDay {
  readonly step: FlowStep;
  readonly day: number;
}

/** The rules that say what happens on which day. */
export type FlowRules = Pick<
  Settings,
  | "chargeAgain"
  | "chargeDaysBefore"
  | "deletionNoticeBefore"
  | "domainsDueBefore"
  | "invoiceDaysBefore"
  | "lateFee"
  | "overdueNoticeDays"
  | "remindDaysBefore"
  | "suspendAfter"
  | "terminateAfter"
>;

/** The days around the one on which it is due. Processors count declined tries. */
export const chargedOn = ({ chargeAgain, chargeDaysBefore }: Pick<Settings, "chargeAgain" | "chargeDaysBefore">) => [
  -chargeDaysBefore,
  ...(chargeAgain === null
    ? []
    : Array.makeBy(chargeAgain.times, (index) => (index + 1) * chargeAgain.every - chargeDaysBefore)),
];

/** The first day on which something is late for so many days. On the day itself nothing is. */
const lateOn = (days: number): number => Math.max(1, days);

const at = (step: FlowStep, ...days: ReadonlyArray<number | null>): ReadonlyArray<FlowDay> =>
  Array.map(Array.filter(days, Predicate.isNotNull), (day) => ({ step, day }));

const lateAt = (step: FlowStep, days: number | null) => at(step, days === null ? null : lateOn(days));

/**
 * So many days after something was due it is deleted. It is suspended before, its customer hears of the day on the next
 * morning at the earliest, and knows of it as long as the operator says.
 */
const deletedAfter = ({
  deletionNoticeBefore,
  suspendAfter,
  terminateAfter,
}: Pick<Settings, "deletionNoticeBefore" | "suspendAfter" | "terminateAfter">): number | null =>
  terminateAfter === null
    ? null
    : Math.max(
        lateOn(terminateAfter),
        deletionNoticeBefore === null ? 0 : lateOn(suspendAfter ?? 0) + 1 + deletionNoticeBefore,
      );

/** So many days after something was due its deletion is announced. */
export const announcedAfter = (rules: Parameters<typeof deletedAfter>[0]): number | null => {
  const day = deletedAfter(rules);
  return day === null || rules.deletionNoticeBefore === null ? null : day - rules.deletionNoticeBefore;
};

/** What happens to a renewal that nobody pays, by the days around the one on which it is due. */
export const flowOf = (rules: FlowRules, what: Renewed): ReadonlyArray<FlowDay> => {
  const days = [
    ...at("invoice", -rules.invoiceDaysBefore[what]),
    ...at("reminder", rules.remindDaysBefore === null ? null : -rules.remindDaysBefore),
    ...at("charge", ...chargedOn(rules)),
    ...at("notice", ...rules.overdueNoticeDays),
    ...lateAt("late_fee", rules.lateFee === null ? null : rules.lateFee.after),
    // A domain is not suspended. It ends some days after it should have been paid.
    ...(what === "domains"
      ? at("expiry", rules.domainsDueBefore)
      : [
          ...lateAt("suspension", rules.suspendAfter),
          ...at("deletion_notice", announcedAfter(rules)),
          ...at("termination", deletedAfter(rules)),
        ]),
  ];
  return Array.sortWith(days, Struct.get("day"), Order.Number);
};

const daysFrom = (dueOn: CalendarDate, offsets: ReadonlyArray<number>): ReadonlyArray<CalendarDate> =>
  Array.map(Array.sort(offsets, Order.Number), (offset) => addDays(dueOn, offset));

/** What a customer has said of when invoices are charged. */
export interface Charged {
  readonly chargeExempt: boolean;
  /** The day of the month on which they want to be charged. */
  readonly chargeDay: number | null;
}

const chosenBy = ({ chargeDay, chargeExempt }: Charged): number | null => (chargeExempt ? null : chargeDay);

/** The first of the days that a customer has chosen which comes after another day. */
const nextChosen = (day: CalendarDate, chosen: number): CalendarDate => {
  const same = addMonths(day, 0, chosen);
  return same > day ? same : addMonths(day, 1, chosen);
};

/**
 * The day on which a customer wants to be charged for what is due on a day: the last one that they have chosen before
 * others are charged for it, so that nothing is overdue because of that. Nothing if they have chosen none.
 */
export const chosenFor = (
  dueOn: CalendarDate,
  { chargeDaysBefore }: Pick<Settings, "chargeDaysBefore">,
  customer: Charged,
): CalendarDate | null => {
  const chosen = chosenBy(customer);
  const usual = addDays(dueOn, -chargeDaysBefore);
  return chosen === null ? null : addMonths(nextChosen(usual, chosen), -1, chosen);
};

/** The last day of what is charged together with that which is due on a day. */
export const chargedAlong = (
  dueOn: CalendarDate,
  { chargeDaysBefore }: Pick<Settings, "chargeDaysBefore">,
  customer: Charged,
): CalendarDate => {
  const chosen = chosenBy(customer);
  return chosen === null ? dueOn : addDays(nextChosen(addDays(dueOn, -chargeDaysBefore), chosen), chargeDaysBefore - 1);
};

/** When an invoice is due, and when it is charged first if that is another day than for others. */
export interface Chargeable {
  readonly dueOn: CalendarDate;
  readonly chargeOn: CalendarDate | null;
}

/** The days on which an invoice is charged. */
export const chargeDays = (
  { chargeOn, dueOn }: Chargeable,
  rules: Pick<Settings, "chargeAgain" | "chargeDaysBefore">,
): ReadonlyArray<CalendarDate> =>
  daysFrom(chargeOn === null ? dueOn : addDays(chargeOn, rules.chargeDaysBefore), chargedOn(rules));

/**
 * When an invoice is charged first because of the day that its customer has chosen. If it is issued only after that day, it
 * is charged as those of others are.
 */
export const chargedFirst = (
  { dueOn, issuedOn }: { readonly dueOn: CalendarDate; readonly issuedOn: CalendarDate },
  rules: Pick<Settings, "chargeDaysBefore">,
  customer: Charged,
): CalendarDate | null => {
  const day = chosenFor(dueOn, rules, customer);
  return day === null || day < issuedOn ? null : day;
};

/** The day on which something is charged whose invoice is still to come. */
export const firstCharge = (
  days: Parameters<typeof chargedFirst>[0],
  rules: Pick<Settings, "chargeDaysBefore">,
  customer: Charged,
): CalendarDate =>
  chargedFirst(days, rules, customer) ?? max(days.issuedOn, addDays(days.dueOn, -rules.chargeDaysBefore));

/** The days on which its customer is told of it: once before it is due, and then as long as it is late. */
export const noticeDays = (
  dueOn: CalendarDate,
  { overdueNoticeDays, remindDaysBefore }: Pick<Settings, "overdueNoticeDays" | "remindDaysBefore">,
): ReadonlyArray<CalendarDate> =>
  daysFrom(dueOn, [...(remindDaysBefore === null ? [] : [-remindDaysBefore]), ...overdueNoticeDays]);

/** How many of the days have come. */
export const reachedBy = (days: ReadonlyArray<CalendarDate>, today: CalendarDate): number =>
  Array.countBy(days, (day) => day <= today);

/** The first of the days that has not had its turn, after so many that had. */
export const following = (days: ReadonlyArray<CalendarDate>, had: number): CalendarDate | null =>
  Option.getOrNull(Array.get(days, had));

/** The same for the day since which it is late. */
export const lateBy = (since: CalendarDate, days: number): CalendarDate => addDays(since, lateOn(days));

/** The day on which an order is cancelled whose invoice nobody pays, if the operator wants that. */
export const givenUpOn = (
  dueOn: CalendarDate,
  { cancelOrdersAfter }: Pick<Settings, "cancelOrdersAfter">,
): CalendarDate | null => (cancelOrdersAfter === null ? null : addDays(dueOn, cancelOrdersAfter));

/** What is set down of an invoice that another system has pursued until today, so that nothing is said or done twice. */
export const pursuedUntil = (today: CalendarDate, dueOn: CalendarDate, settings: Settings) => ({
  remindersSent: reachedBy(noticeDays(dueOn, settings), today),
  overdueNotices: reachedBy(daysFrom(dueOn, settings.overdueNoticeDays), today),
  chargesTried: reachedBy(chargeDays({ dueOn, chargeOn: null }, settings), today),
  lateFeeAdded: settings.lateFee !== null && lateBy(dueOn, settings.lateFee.after) <= today,
});
