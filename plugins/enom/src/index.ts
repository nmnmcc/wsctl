/** Domains at Enom. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { enom } from "./Enom.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "enom",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#enom",
  texts,
  provides: { registrars: { enom } },
});
