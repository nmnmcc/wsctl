/** Domains at CentralNic Reseller. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { centralnic } from "./CentralNic.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "centralnic",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#centralnic-reseller",
  texts,
  provides: { registrars: { centralnic } },
});
