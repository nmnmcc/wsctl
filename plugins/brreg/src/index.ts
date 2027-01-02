/** The Brønnøysund registers, which say whether a company in Norway is registered for VAT. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { brreg } from "./Brreg.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "brreg",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#tax-authorities",
  texts,
  provides: { authorities: { brreg } },
});
