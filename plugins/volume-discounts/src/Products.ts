/** What is ordered in numbers costs less each. */
import { Decider, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";

import { lessFrom } from "./texts.ts";

export const products = Decider.make({
  settings: Schema.Struct({ steps: Setting.Percentages }),
  open: ({ steps }) => Effect.succeed({ steps }),
  decides: {
    Product: ({ price, together }, { steps }) => {
      const step = Setting.percentageAt(steps, together);
      return Effect.succeed(
        step && {
          price: Money.Amount.subtract(price, Money.Rate.of(price, step.rate)),
          reason: lessFrom(step),
        },
      );
    },
  },
});
