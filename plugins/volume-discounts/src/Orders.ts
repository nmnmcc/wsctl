/** Whoever orders for more at once pays less for all of it. */
import { Decider, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";

import { lessOverall } from "./texts.ts";

export const orders = Decider.make({
  settings: Schema.Struct({ steps: Setting.Percentages, currency: Setting.Currency }),
  open: (settings) => Effect.succeed(settings),
  decides: {
    Cart: ({ currency, sum }, settings) => {
      const { steps } = settings;
      const step =
        currency.code === settings.currency ? Setting.percentageAt(steps, sum / 10 ** currency.decimals) : null;
      return Effect.succeed(
        step && { amount: Money.Amount.negate(Money.Rate.of(sum, step.rate)), reason: lessOverall(step) },
      );
    },
  },
});
