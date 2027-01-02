/** The panel TCAdmin, in its third version. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { tcadmin } from "./TCAdmin.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "tcadmin",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#tcadmin",
  texts,
  provides: { panels: { tcadmin } },
});
