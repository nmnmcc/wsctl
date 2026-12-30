/** Whoever has paid many invoices has more time for the next one. */
import { Decider, Domain, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { and, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { because } from "./texts.ts";

const { invoices } = Tables.records;

const settings = Schema.Struct({
  paid: Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 1000 })),
  days: Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 365 })),
});

/** What was due on a day waits until some days after it, if that is still to come. */
const waiting = Effect.fnUntraced(function* (
  { party: { customer }, today }: Decider.Asked,
  dueOn: Domain.CalendarDate | null,
  { days, paid }: typeof settings.Type,
) {
  if (customer === null || dueOn === null) return null;
  const until = Domain.Days.addDays(dueOn, days);
  if (!Domain.Days.isAfter(until, today)) return null;
  const { read } = yield* Tables.Database;
  const count = yield* read.$count(invoices, and(eq(invoices.customerId, customer), eq(invoices.status, "paid")));
  return count < paid ? null : { until, reason: because(({ regular }) => regular) };
});

export const regulars = Decider.make({
  settings,
  open: (given) => Effect.succeed(given),
  decides: {
    LateFee: (question, given) => waiting(question, question.dueOn, given),
    Suspension: (question, given) => waiting(question, question.dueOn, given),
  },
});
