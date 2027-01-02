/** Everything that a FOSSBilling knows, for whoever moves to wsctl. */
import { Importer, Plugin } from "@nmnmcc/wsctl/plugin";

import { read, settings } from "./FossBilling.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "fossbilling",
  manual: "https://nmnmcc.github.io/wsctl/docs/moving-in/#from-a-fossbilling",
  texts,
  provides: { importers: { fossbilling: Importer.make({ settings, read }) } },
});
