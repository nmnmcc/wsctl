/** Everything that a WHMCS knows, for whoever moves to wsctl. */
import { Importer, Plugin } from "@nmnmcc/wsctl/plugin";

import { settings } from "./Asking.ts";
import { texts } from "./texts.ts";
import { read } from "./Whmcs.ts";

export default Plugin.make({
  name: "whmcs",
  texts,
  provides: { importers: { whmcs: Importer.make({ settings, read }) } },
});
