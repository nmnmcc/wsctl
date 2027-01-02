/** The panel KeyHelp. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { keyhelp } from "./KeyHelp.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "keyhelp",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#keyhelp",
  texts,
  provides: { panels: { keyhelp } },
});
