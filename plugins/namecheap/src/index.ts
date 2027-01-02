/** Domains at Namecheap. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { namecheap } from "./Namecheap.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "namecheap",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#registrars",
  texts,
  provides: { registrars: { namecheap } },
});
