import { describe, expect, it } from "@effect/vitest";
import { Option } from "effect";

import { ClockTime } from "#domain/ClockTime";
import { Repetition, repetitionOf } from "#domain/Repetition";

const at = ClockTime.make("03:05");

describe("A schedule of cron", () => {
  it.each([
    ["*/15 * * * *", Repetition.Minutes({ every: 15 })],
    ["0 * * * *", Repetition.Hourly({ minute: 0 })],
    ["5 3 * * *", Repetition.Daily({ at })],
    ["5 3 * * 1", Repetition.Weekly({ at, weekday: 1 })],
    ["5 3 31 * *", Repetition.Monthly({ at, day: 31 })],
  ])("%s has words of its own", (schedule, said) => {
    expect(repetitionOf(schedule)).toEqual(Option.some(said));
  });

  it("has two numbers for Sunday", () => {
    expect(repetitionOf("5 3 * * 7")).toEqual(repetitionOf("5 3 * * 0"));
  });

  it.each(["*/7 * * * *", "0 3 1 1 *", "0 3 1 * 1", "0 9-17 * * *", "0 25 * * *", "60 3 * * *", ""])(
    "%s has none",
    (schedule) => {
      expect(repetitionOf(schedule)).toEqual(Option.none());
    },
  );
});
