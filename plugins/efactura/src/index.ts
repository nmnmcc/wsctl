/** RO e-Factura, through which companies in Romania have to send their invoices. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { efactura } from "./EFactura.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "efactura",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#romania-ro-e-factura",
  texts,
  provides: { invoiceSystems: { efactura } },
  migrations: "drizzle",
});
