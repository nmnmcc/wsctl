/** The more domains somebody has, the less each new one costs. */
import { Decider, Domain, Money, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { and, eq, inArray } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { lessFrom } from "./texts.ts";

const { domains: all } = Tables.records;

export const domains = Decider.make({
  settings: Schema.Struct({ steps: Setting.Percentages, renewals: Setting.Flag }),
  open: (settings) => Effect.succeed(settings),
  decides: {
    Domain: Effect.fnUntraced(function* ({ first, party: { customer }, renewal, together }, { renewals, steps }) {
      const { read } = yield* Tables.Database;
      const owned =
        customer === null
          ? 0
          : yield* read.$count(
              all,
              and(eq(all.customerId, customer), inArray(all.status, Domain.OpenDomainStatus.literals)),
            );
      const step = Setting.percentageAt(steps, owned + together);
      if (step === null) return null;
      const less = (price: Money.Amount.Amount) => Money.Amount.subtract(price, Money.Rate.of(price, step.rate));
      return {
        first: less(first),
        renewal: renewals ? less(renewal) : renewal,
        reason: lessFrom(step),
      };
    }),
  },
});
