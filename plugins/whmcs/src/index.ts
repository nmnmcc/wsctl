/** Everything that a WHMCS knows, for whoever moves to wsctl. */
import { Importer, Plugin } from "@nmnmcc/wsctl/plugin";

import { settings } from "./Asking.ts";
import { texts } from "./texts.ts";
import { read } from "./Whmcs.ts";

export default Plugin.make({
  name: "whmcs",
  manual: "https://nmnmcc.github.io/wsctl/docs/moving-in/#from-a-whmcs",
  texts,
  provides: { importers: { whmcs: Importer.make({ settings, read }) } },
});
