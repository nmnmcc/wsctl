import { assert, describe, it } from "@effect/vitest";
import { Array, DateTime } from "effect";

import { restOf, spansOf } from "#customer/pages/content/Hours";
import { CalendarDate } from "#domain/CalendarDate";
import { ClockTime } from "#domain/ClockTime";
import { always, type Shift, type WorkWeek } from "#domain/WorkTime";

const shift = (from: string, until: string): Shift => ({ from: ClockTime.make(from), until: ClockTime.make(until) });
const day = shift("09:00", "18:00");
const workdays: WorkWeek = {
  monday: day,
  tuesday: day,
  wednesday: day,
  thursday: day,
  friday: day,
  saturday: null,
  sunday: null,
};

const tokyo = DateTime.zoneMakeNamedUnsafe("Asia/Tokyo");
const berlin = DateTime.zoneMakeNamedUnsafe("Europe/Berlin");
const newYork = DateTime.zoneMakeNamedUnsafe("America/New_York");
const today = CalendarDate.make("2026-12-30");

/** What somebody reads of the hours of a week in Tokyo. Its first day is a Monday. */
const told = (week: WorkWeek, zone: DateTime.TimeZone) =>
  Array.map(spansOf({ week, timeZone: tokyo }, zone, today), ({ span, told: { shift: hours } }) => [
    span.from,
    span.until,
    hours?.from,
    hours?.until,
  ]);

describe("The hours of the support", () => {
  it("have the days in one that follow each other and are alike, and not those on which nobody is there", () => {
    assert.deepStrictEqual<unknown>(told({ ...workdays, wednesday: shift("10:00", "14:00") }, tokyo), [
      ["2001-01-01", "2001-01-02", "09:00", "18:00"],
      ["2001-01-03", "2001-01-03", "10:00", "14:00"],
      ["2001-01-04", "2001-01-05", "09:00", "18:00"],
    ]);
    assert.strictEqual(told(always, tokyo).length, 1);
  });

  it("are on the clocks of whoever reads them, for whom they may begin on the day before", () => {
    assert.deepStrictEqual<unknown>(told(workdays, berlin), [["2001-01-01", "2001-01-05", "01:00", "10:00"]]);
    assert.deepStrictEqual<unknown>(told(workdays, newYork), [
      ["2001-01-01", "2001-01-04", "19:00", "04:00"],
      ["2001-01-07", "2001-01-07", "19:00", "04:00"],
    ]);
  });

  it("are missing on a rest day from when somebody would be there", () => {
    const newYear = { day: CalendarDate.make("2027-01-01"), shift: null };
    const time = { week: workdays, timeZone: tokyo };
    assert.strictEqual(restOf(time, berlin, newYear).on, "2027-01-01");
    assert.strictEqual(restOf(time, newYork, newYear).on, "2026-12-31");
    const short = restOf(time, berlin, { ...newYear, shift: shift("13:00", "15:00") });
    assert.deepStrictEqual(short.shift, shift("05:00", "07:00"));
  });
});
