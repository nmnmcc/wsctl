/** Adyen, through which customers pay in any way that the operator has agreed on with it. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { adyen } from "./Adyen.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "adyen",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#adyen",
  texts,
  provides: { gateways: { adyen } },
  migrations: "drizzle",
});
