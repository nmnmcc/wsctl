/** HMRC, which says whether a VAT number of the United Kingdom is valid. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { hmrc } from "./Hmrc.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "hmrc",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#tax-authorities",
  texts,
  provides: { authorities: { hmrc } },
});
