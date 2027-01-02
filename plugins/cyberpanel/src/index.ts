/** The panel CyberPanel. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { cyberpanel } from "./CyberPanel.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "cyberpanel", texts, provides: { panels: { cyberpanel } } });
