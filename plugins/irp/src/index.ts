/** The Invoice Registration Portals of India, which give each invoice to a business its reference number. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { irp } from "./Irp.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "irp",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#india-invoice-registration-portals",
  texts,
  provides: { invoiceSystems: { irp } },
});
