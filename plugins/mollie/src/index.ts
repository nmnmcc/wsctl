/** Mollie, through which customers pay in any way that the operator switches on there. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { mollie } from "./Mollie.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "mollie",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#mollie",
  texts,
  provides: { gateways: { mollie } },
});
