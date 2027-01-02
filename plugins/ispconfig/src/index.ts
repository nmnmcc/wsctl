/** The panel ISPConfig. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { ispconfig } from "./ISPConfig.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "ispconfig",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#ispconfig",
  texts,
  provides: { panels: { ispconfig } },
});
