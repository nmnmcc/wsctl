/** The approved platforms (plateformes agréées) through which companies in France have to send their invoices. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { facture } from "./Facture.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "facture",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#france-approved-platforms",
  texts,
  provides: { invoiceSystems: { facture } },
});
