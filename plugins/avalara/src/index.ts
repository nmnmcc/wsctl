/** Avalara AvaTax, which knows the sales tax of each address in the United States. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { avalara } from "./Avalara.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "avalara",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#tax-services",
  texts,
  provides: { taxServices: { avalara } },
});
