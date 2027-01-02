/** Domains at OpenSRS. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { opensrs } from "./OpenSRS.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "opensrs",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#opensrs",
  texts,
  provides: { registrars: { opensrs } },
});
