/** Virtual machines of Virtualizor. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { texts } from "./texts.ts";
import { virtualizor } from "./Virtualizor.ts";

export default Plugin.make({
  name: "virtualizor",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#virtualizor",
  texts,
  provides: { panels: { virtualizor } },
});
