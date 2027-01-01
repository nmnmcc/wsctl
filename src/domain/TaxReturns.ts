/**
 * The tax returns that the operator files: how often, by which day, and for which part of the taxes. What the law of a
 * country wants is for the operator to say, as wsctl knows none.
 */
import { Array, Equal, Schema, Struct } from "effect";

import {
  addDays,
  addMonths,
  CalendarDate,
  isAfter,
  isBefore,
  startOfMonth,
  startOfQuarter,
  yearOf,
} from "./CalendarDate.ts";
import { TaxReturnId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { fitting } from "./Problem.ts";
import { Rate } from "./Rate.ts";
import type { Span } from "./Spans.ts";
import { CountryCode, Line, Notes } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";

/** How long the time is that one return is about. */
export const ReturnPeriod = Schema.Literals(["month", "quarter", "year"]);
export type ReturnPeriod = typeof ReturnPeriod.Type;

const months = { month: 1, quarter: 3, year: 12 } as const satisfies Record<ReturnPeriod, number>;

/** Which of the taxes belong to a return. */
export const TaxScope = Schema.TaggedUnion({
  /** What was charged to buyers in these countries. */
  Within: { countries: Schema.Array(CountryCode).check(Schema.isMinLength(1), Schema.isUnique()) },
  /** What was charged to all others, or to all if none are named. */
  Outside: { countries: Schema.Array(CountryCode).check(Schema.isUnique()) },
  /** What was sold to buyers who pay the tax on it themselves. */
  ReverseCharge: {},
});
export type TaxScope = typeof TaxScope.Type;

const terms = {
  every: ReturnPeriod,
  scope: TaxScope,
  /** A day in the first period that is filed. */
  startsOn: CalendarDate,
};

export const TaxReturnInput = Schema.Struct({
  /** What the operator calls it. */
  name: Line,
  ...terms,
  /** A day in the last period, if there is to be one. */
  endsOn: Schema.NullOr(CalendarDate),
  /** It is due so many months after the month in which its period ends. */
  dueMonths: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 24 })),
  /** On this day of that month, or on its last one if it has fewer. */
  dueDay: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 31 })),
}).check(
  fitting("endsOn", "end_after_start", ({ endsOn, startsOn }) => endsOn === null || !isBefore(endsOn, startsOn)),
);
export type TaxReturnInput = typeof TaxReturnInput.Type;

/** What cannot be another any more once a period was filed, as it would mean other periods and figures. */
export const areSameTerms = (one: TaxReturnInput, other: TaxReturnInput): boolean =>
  Equal.equals(Struct.pick(one, Struct.keys(terms)), Struct.pick(other, Struct.keys(terms)));

/** The period of a return that a day is in. */
export const periodAt = (every: ReturnPeriod, day: CalendarDate): Span => {
  const from = {
    month: startOfMonth,
    quarter: startOfQuarter,
    year: (one: CalendarDate) => CalendarDate.make(`${yearOf(one)}-01-01`),
  }[every](day);
  return { from, until: addDays(addMonths(from, months[every], 1), -1) };
};

/** So many periods of a return are told at most, the latest of them. */
const mostPeriods = 120;

/** The periods of a return from its first one until the one of today, the latest first. */
export const periodsOf = (
  { endsOn, every, startsOn }: Pick<TaxReturnInput, "endsOn" | "every" | "startsOn">,
  today: CalendarDate,
): ReadonlyArray<Span> => {
  const last = periodAt(every, endsOn !== null && isBefore(endsOn, today) ? endsOn : today);
  const first = periodAt(every, startsOn);
  return Array.filter(
    Array.makeBy(mostPeriods, (index) => periodAt(every, addMonths(last.from, -index * months[every], 1))),
    ({ from }) => !isBefore(from, first.from),
  );
};

/** The day by which a return about a period is due. */
export const dueOn = (
  { dueDay, dueMonths }: Pick<TaxReturnInput, "dueDay" | "dueMonths">,
  { until }: Pick<Span, "until">,
): CalendarDate => addMonths(until, dueMonths, dueDay);

/** A period that is to be filed, with the day by which that is due. */
export interface Filing {
  readonly id: TaxReturnId;
  readonly name: string;
  readonly span: Span;
  readonly dueOn: CalendarDate;
}

/** What was charged in a country at a rate, in one currency. */
export const TaxFigure = Schema.Struct({
  /** Of the buyers, if it is known. */
  country: Schema.NullOr(CountryCode),
  tax: TranslatedLine,
  /** Nothing for what a service has said, which told no rate. */
  rate: Schema.NullOr(Rate),
  /** Invoices, and what has corrected them. */
  documents: Schema.Int,
  base: Money,
  charged: Money,
});
export type TaxFigure = typeof TaxFigure.Type;

export const TaxFilingInput = Schema.Struct({
  /** Such as the number under which the authority has it. */
  note: Notes,
});
export type TaxFilingInput = typeof TaxFilingInput.Type;

export const TaxFiling = Schema.Struct({
  filedAt: Schema.DateTimeUtc,
  /** Who has noted it, unless they are not there any more. */
  by: Schema.NullOr(Schema.String),
  note: Schema.String,
  /** The figures as they were then. */
  figures: Schema.Array(TaxFigure),
});
export type TaxFiling = typeof TaxFiling.Type;

export const TaxPeriod = Schema.Struct({
  from: CalendarDate,
  until: CalendarDate,
  dueOn: CalendarDate,
  /** The figures of now. Taxes count for the day on which an invoice was paid, as in the report on them. */
  figures: Schema.Array(TaxFigure),
  filing: Schema.NullOr(TaxFiling),
  /** Whether the figures are others by now than those that were filed. */
  hasChanged: Schema.Boolean,
});
export type TaxPeriod = typeof TaxPeriod.Type;

export const TaxReturnView = Schema.Struct({
  id: TaxReturnId,
  ...TaxReturnInput.fields,
  /** Until today, the latest first. */
  periods: Schema.Array(TaxPeriod),
});
export type TaxReturnView = typeof TaxReturnView.Type;

export const TaxReturnList = Schema.Struct({
  returns: Schema.Array(TaxReturnView),
  /** The countries that a return can name: that of the operator, those of buyers, and those that a return names already. */
  countries: Schema.Array(CountryCode),
});
export type TaxReturnList = typeof TaxReturnList.Type;

/** How far a period is. */
export const TaxPeriodState = Schema.Literals(["running", "due", "overdue", "filed", "changed"]);
export type TaxPeriodState = typeof TaxPeriodState.Type;

export const stateOf = (
  { dueOn: due, filing, hasChanged, until }: Pick<TaxPeriod, "dueOn" | "filing" | "hasChanged" | "until">,
  today: CalendarDate,
): TaxPeriodState => {
  if (filing !== null) return hasChanged ? "changed" : "filed";
  if (!isBefore(until, today)) return "running";
  return isAfter(today, due) ? "overdue" : "due";
};
