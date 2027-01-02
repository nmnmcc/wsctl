/** KSeF (Krajowy System e-Faktur), in which companies in Poland have to issue their invoices. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { ksef } from "./Ksef.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "ksef",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#poland-ksef",
  texts,
  provides: { invoiceSystems: { ksef } },
});
