/** Open Exchange Rates, which knows the rates of nearly every currency. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { openExchangeRates } from "./OpenExchangeRates.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "open-exchange-rates",
  manual: "https://nmnmcc.github.io/wsctl/docs/billing/#several-currencies",
  texts,
  provides: { rateSources: { "open-exchange-rates": openExchangeRates } },
});
