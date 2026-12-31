/** The days on which offices in Poland work: from Monday to Friday, but for the holidays that the law names. */
import { Domain } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, String } from "effect";

const { CalendarDate, Days } = Domain;

/** The holidays that have the same date every year. Christmas Eve is one since 2025. */
const fixed = ["01-01", "01-06", "05-01", "05-03", "08-15", "11-01", "11-11", "12-24", "12-25", "12-26"];

/** The holidays that move with Easter and fall on a day on which offices would work: Easter Monday and Corpus Christi. */
const moving = [1, 60];

/** Easter Sunday of a year, by the rule of Gauss as Meeus and Jones wrote it down. */
export const easterOf = (year: number): Domain.CalendarDate => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const sinceMarch = h + l - 7 * m + 21;
  return Days.addDays(CalendarDate.make(`${year}-03-01`), sinceMarch);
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

/** The first working day after a day. */
export const nextWorkingDay = (day: Domain.CalendarDate): Domain.CalendarDate => {
  const next = Days.addDays(day, 1);
  return isWorkingDay(next) ? next : nextWorkingDay(next);
};
