/** Everything that a WISECP knows, for whoever moves to wsctl. */
import { Importer, Plugin } from "@nmnmcc/wsctl/plugin";

import { settings } from "./Asking.ts";
import { texts } from "./texts.ts";
import { read } from "./Wisecp.ts";

export default Plugin.make({
  name: "wisecp",
  manual: "https://nmnmcc.github.io/wsctl/docs/moving-in/#from-a-wisecp",
  texts,
  provides: { importers: { wisecp: Importer.make({ settings, read }) } },
});
