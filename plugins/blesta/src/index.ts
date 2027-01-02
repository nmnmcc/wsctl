/** Everything that a Blesta knows, for whoever moves to wsctl. */
import { Importer, Plugin } from "@nmnmcc/wsctl/plugin";

import { settings } from "./Asking.ts";
import { read } from "./Blesta.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "blesta",
  manual: "https://nmnmcc.github.io/wsctl/docs/moving-in/#from-a-blesta",
  texts,
  provides: { importers: { blesta: Importer.make({ settings, read }) } },
});
