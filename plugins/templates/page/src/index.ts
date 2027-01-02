/** A point for each paid invoice: what the plugin brings, and what it does by itself. */
import { Plugin } from "@nmnmcc/wsctl/plugin";
import { Effect } from "effect";

import { catchUp } from "./commands.ts";
import { held, own, ranking } from "./pages.ts";
import { give } from "./points.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "acme",
  texts,
  provides: { pages: { ranking, own }, sections: { held }, commands: { "catch-up": catchUp } },
  migrations: "drizzle",
  listens: {
    InvoicePaid: ({ activity, customerId }) =>
      customerId === null ? Effect.void : give({ id: activity.invoiceId, customer: customerId, sum: 1 }),
  },
});
