/** The panel Virtualmin. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { texts } from "./texts.ts";
import { virtualmin } from "./Virtualmin.ts";

export default Plugin.make({
  name: "virtualmin",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#virtualmin",
  texts,
  provides: { panels: { virtualmin } },
});
