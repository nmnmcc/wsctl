/** The panel Plesk. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { plesk } from "./Plesk.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "plesk",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#plesk",
  texts,
  provides: { panels: { plesk } },
});
