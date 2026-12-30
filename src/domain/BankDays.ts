/** The days on which banks in Europe settle payments in euros with one another, which all of them keep to (TARGET). */
import { Array, String } from "effect";

import { addDays, CalendarDate, yearOf } from "./CalendarDate.ts";
import { always, workday } from "./WorkTime.ts";

/** The Sunday of Easter in a year of the Gregorian calendar, after Meeus, Jones and Butcher. */
const easterIn = (year: number): CalendarDate => {
  const century = Math.floor(year / 100);
  const golden = year % 19;
  const leaps = Math.floor(century / 4);
  const moon =
    (19 * golden + century - leaps - Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3) + 15) % 30;
  const inCentury = year % 100;
  const weekday = (32 + 2 * (century % 4) + 2 * Math.floor(inCentury / 4) - moon - (inCentury % 4)) % 7;
  const late = Math.floor((golden + 11 * moon + 22 * weekday) / 451);
  const days = moon + weekday - 7 * late + 114;
  const month = Math.floor(days / 31);
  return CalendarDate.make(`${year}-0${month}-${String.padStart(2, "0")(`${(days % 31) + 1}`)}`);
};

/** The days of a year on which they are closed, besides weekends. */
const closedIn = (year: number): ReadonlyArray<CalendarDate> => {
  const easter = easterIn(year);
  return [
    CalendarDate.make(`${year}-01-01`),
    addDays(easter, -2),
    addDays(easter, 1),
    CalendarDate.make(`${year}-05-01`),
    CalendarDate.make(`${year}-12-25`),
    CalendarDate.make(`${year}-12-26`),
  ];
};

/**
 * The day that is so many bank days after another one. Without any it is that day itself, or the next one on which banks
 * settle.
 *
 * **Example** (Over Easter, and over the turn of a year)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { bankDay } from "#domain/BankDays";
 * import { CalendarDate } from "#domain/CalendarDate";
 *
 * deepStrictEqual(bankDay(CalendarDate.make("2027-03-25"), 1), "2027-03-30");
 * deepStrictEqual(bankDay(CalendarDate.make("2026-12-31"), 1), "2027-01-04");
 * deepStrictEqual(bankDay(CalendarDate.make("2027-05-01"), 0), "2027-05-03");
 * ```
 */
export const bankDay = (from: CalendarDate, days: number): CalendarDate => {
  const year = Number(yearOf(from));
  const restDays = Array.map(Array.flatMap([year, year + 1], closedIn), (day) => ({ day, name: {}, shift: null }));
  return workday({ week: { ...always, saturday: null, sunday: null }, restDays }, from, days);
};

/** The last bank day before another day. */
export const bankDayBefore = (day: CalendarDate): CalendarDate => {
  const before = addDays(day, -1);
  return bankDay(before, 0) === before ? before : bankDayBefore(before);
};
