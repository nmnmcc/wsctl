/** Everything that a HostBill knows, for whoever moves to wsctl. */
import { Importer, Plugin } from "@nmnmcc/wsctl/plugin";

import { read, settings } from "./HostBill.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "hostbill",
  texts,
  provides: { importers: { hostbill: Importer.make({ settings, read }) } },
});
