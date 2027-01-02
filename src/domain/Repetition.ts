/** When a task of a website runs, for those who do not read what cron has: the few schedules that most tasks have. */
import { Data, Option, Schema, String } from "effect";

import { ClockTime } from "./ClockTime.ts";

export type Repetition = Data.TaggedEnum<{
  /** Every so many minutes, evenly over the hour. */
  Minutes: { readonly every: number };
  Hourly: { readonly minute: number };
  Daily: { readonly at: ClockTime };
  /** Sunday is 0. */
  Weekly: { readonly at: ClockTime; readonly weekday: number };
  Monthly: { readonly at: ClockTime; readonly day: number };
}>;
export const Repetition = Data.taggedEnum<Repetition>();

const from = (minimum: number, maximum: number) =>
  Schema.FiniteFromString.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const Minute = from(0, 59);
const Hour = from(0, 23);

const read = {
  minutes: Schema.decodeUnknownOption(Schema.TemplateLiteralParser(["*/", from(1, 30), " * * * *"])),
  hourly: Schema.decodeUnknownOption(Schema.TemplateLiteralParser([Minute, " * * * *"])),
  daily: Schema.decodeUnknownOption(Schema.TemplateLiteralParser([Minute, " ", Hour, " * * *"])),
  weekly: Schema.decodeUnknownOption(Schema.TemplateLiteralParser([Minute, " ", Hour, " * * ", from(0, 7)])),
  monthly: Schema.decodeUnknownOption(Schema.TemplateLiteralParser([Minute, " ", Hour, " ", from(1, 31), " * *"])),
};

const inTwo = (part: number) => String.padStart(2, "0")(`${part}`);
const clockOf = (hour: number, minute: number) => ClockTime.make(`${inTwo(hour)}:${inTwo(minute)}`);

/** What a schedule of cron says, if it is one of these. */
export const repetitionOf = (schedule: string): Option.Option<Repetition> =>
  Option.firstSomeOf<Repetition>([
    read.minutes(schedule).pipe(
      Option.map(([, every]) => Repetition.Minutes({ every })),
      // Cron begins anew with every hour, so that any other number leaves a shorter pause at its end.
      Option.filter(({ every }) => 60 % every === 0),
    ),
    Option.map(read.hourly(schedule), ([minute]) => Repetition.Hourly({ minute })),
    Option.map(read.daily(schedule), ([minute, , hour]) => Repetition.Daily({ at: clockOf(hour, minute) })),
    Option.map(read.weekly(schedule), ([minute, , hour, , weekday]) =>
      Repetition.Weekly({ at: clockOf(hour, minute), weekday: weekday % 7 }),
    ),
    Option.map(read.monthly(schedule), ([minute, , hour, , day]) =>
      Repetition.Monthly({ at: clockOf(hour, minute), day }),
    ),
  ]);
