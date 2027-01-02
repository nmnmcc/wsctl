/** The panel CyberPanel. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { cyberpanel } from "./CyberPanel.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "cyberpanel",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#cyberpanel",
  texts,
  provides: { panels: { cyberpanel } },
});
