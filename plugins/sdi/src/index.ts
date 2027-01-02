/** The Sistema di Interscambio, through which every invoice of a company in Italy goes. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { sdi } from "./Sdi.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "sdi",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#italy-sistema-di-interscambio",
  texts,
  provides: { invoiceSystems: { sdi } },
});
