/** The access point e-invoice.be to Peppol. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { einvoicebe } from "./EInvoiceBe.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "einvoicebe",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#peppol-access-points",
  texts,
  provides: { accessPoints: { einvoicebe } },
});
