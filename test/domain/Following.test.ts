import { assert, describe, it } from "@effect/vitest";

import { CalendarDate } from "#domain/CalendarDate";
import { mailDaysOf } from "#domain/Following";

const day = (text: string) => CalendarDate.make(text);
const today = day("2027-01-05");

describe("The mails about planned work", () => {
  it("go out a week and a day before it begins, and at once if that is wanted", () => {
    const startsOn = day("2027-01-14");
    assert.deepStrictEqual(mailDaysOf({ startsOn, today, isMailed: false }), [day("2027-01-07"), day("2027-01-13")]);
    assert.deepStrictEqual(mailDaysOf({ startsOn, today, isMailed: true }), [
      today,
      day("2027-01-07"),
      day("2027-01-13"),
    ]);
  });

  it("go out once on a day, also if the week before has begun", () => {
    const startsOn = day("2027-01-08");
    assert.deepStrictEqual(mailDaysOf({ startsOn, today, isMailed: false }), [today, day("2027-01-07")]);
    assert.deepStrictEqual(mailDaysOf({ startsOn, today, isMailed: true }), [today, day("2027-01-07")]);
  });

  it("do not announce what is over", () => {
    const startsOn = day("2027-01-01");
    assert.deepStrictEqual(mailDaysOf({ startsOn, today, isMailed: false }), []);
    assert.deepStrictEqual(mailDaysOf({ startsOn, today, isMailed: true }), [today]);
  });
});
