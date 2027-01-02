/** Virtual machines of SolusVM 1. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { solusvm1 } from "./SolusVm1.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "solusvm1",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#solusvm-1",
  texts,
  provides: { panels: { solusvm1 } },
});
