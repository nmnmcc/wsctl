/** Square, through which customers pay by card on its checkout page. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { square } from "./Square.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "square",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#square",
  texts,
  provides: { gateways: { square } },
});
