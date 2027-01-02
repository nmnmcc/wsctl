/** Lexware Office, a program for accounting in Germany. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { lexware } from "./Lexware.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "lexware",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#lexware-office",
  texts,
  provides: { bookkeepers: { lexware } },
});
