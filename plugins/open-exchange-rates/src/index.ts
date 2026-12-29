/** Open Exchange Rates, which knows the rates of nearly every currency. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { openExchangeRates } from "./OpenExchangeRates.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "open-exchange-rates",
  texts,
  provides: { rateSources: { "open-exchange-rates": openExchangeRates } },
});
