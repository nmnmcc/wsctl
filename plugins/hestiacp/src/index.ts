/** The panel HestiaCP. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { hestiacp } from "./HestiaCP.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "hestiacp",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#hestiacp",
  texts,
  provides: { panels: { hestiacp } },
});
