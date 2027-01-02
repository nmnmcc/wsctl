/** sevdesk, a program for accounting in Germany. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { sevdesk } from "./Sevdesk.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "sevdesk",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#sevdesk",
  texts,
  provides: { bookkeepers: { sevdesk } },
});
