/** FraudLabs Pro, which says whether an order looks like a fraud. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { fraudlabspro } from "./FraudLabsPro.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "fraudlabspro",
  manual: "https://nmnmcc.github.io/wsctl/docs/billing/#fraud-checks",
  texts,
  provides: { assessors: { fraudlabspro } },
});
