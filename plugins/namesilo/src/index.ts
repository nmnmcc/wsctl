/** Domains at NameSilo. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { namesilo } from "./NameSilo.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "namesilo",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#registrars",
  texts,
  provides: { registrars: { namesilo } },
});
