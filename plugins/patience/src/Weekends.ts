/** Nothing is charged or suspended on a weekend, as nobody is there to help. */
import { Decider, Domain, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Schema } from "effect";

import { because } from "./texts.ts";

/** The days of each weekend, as days of a week that begins with Sunday as 0. */
const weekendDays = { saturday: [6, 0], friday: [5, 6] } as const;

const waiting = (today: Domain.CalendarDate, days: ReadonlyArray<number>) => {
  const isFree = (day: Domain.CalendarDate) => Array.contains(days, Domain.Days.weekday(day));
  if (!isFree(today)) return null;
  const tomorrow = Domain.Days.addDays(today, 1);
  return {
    until: isFree(tomorrow) ? Domain.Days.addDays(today, 2) : tomorrow,
    reason: because(({ weekend }) => weekend),
  };
};

export const weekends = Decider.make({
  settings: Schema.Struct({ weekend: Setting.Choice(["saturday", "friday"]) }),
  open: ({ weekend }) => Effect.succeed(weekendDays[weekend]),
  decides: {
    LateFee: ({ today }, days) => Effect.succeed(waiting(today, days)),
    Suspension: ({ today }, days) => Effect.succeed(waiting(today, days)),
  },
});
