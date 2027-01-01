/**
 * Working days as Regulation (EEC, Euratom) No 1182/71 counts them, by which the law on RO e-Factura goes: all but Saturdays,
 * Sundays and the holidays of Romania.
 */
import { Domain } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, String } from "effect";

const { CalendarDate, Days } = Domain;

/** The holidays that have the same date every year. */
const fixed = [
  "01-01",
  "01-02",
  "01-06",
  "01-07",
  "01-24",
  "05-01",
  "06-01",
  "08-15",
  "11-30",
  "12-01",
  "12-25",
  "12-26",
];

/** The holidays that move with Easter and fall on a working day: Good Friday, Easter Monday and Whit Monday. */
const moving = [-2, 1, 50];

/**
 * Easter Sunday of the Orthodox Church, by the rule of Meeus for the Julian calendar. Until 2099 that is thirteen days
 * behind, so its 22 March is 4 April.
 */
export const easterOf = (year: number): Domain.CalendarDate => {
  const d = (19 * (year % 19) + 15) % 30;
  const e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7;
  return Days.addDays(CalendarDate.make(`${year}-04-04`), d + e);
};

const isWorkingDay = (day: Domain.CalendarDate): boolean => {
  const weekday = Days.weekday(day);
  const easter = easterOf(DateTime.getPartUtc(Days.midnight(day), "year"));
  return (
    weekday !== 0 &&
    weekday !== 6 &&
    !Array.some(fixed, (date) => String.endsWith(date)(day)) &&
    !Array.some(moving, (days) => Days.addDays(easter, days) === day)
  );
};

/** The last of so many working days after a day, which does not count itself. */
export const afterWorkingDays = (day: Domain.CalendarDate, count: number): Domain.CalendarDate => {
  if (count === 0) return day;
  const next = Days.addDays(day, 1);
  return afterWorkingDays(next, isWorkingDay(next) ? count - 1 : count);
};
