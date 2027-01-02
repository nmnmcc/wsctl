/** minFraud by MaxMind, which says how likely an order is a fraud. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { minfraud } from "./MinFraud.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "minfraud",
  manual: "https://nmnmcc.github.io/wsctl/docs/billing/#fraud-checks",
  texts,
  provides: { assessors: { minfraud } },
});
