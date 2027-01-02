/** The panel of cPanel & WHM. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { cpanel } from "./CPanel.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "cpanel",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#cpanel--whm",
  texts,
  provides: { panels: { cpanel } },
});
