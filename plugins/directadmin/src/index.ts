/** The panel DirectAdmin. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { directadmin } from "./DirectAdmin.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "directadmin",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#directadmin",
  texts,
  provides: { panels: { directadmin } },
});
