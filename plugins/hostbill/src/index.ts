/** Everything that a HostBill knows, for whoever moves to wsctl. */
import { Importer, Plugin } from "@nmnmcc/wsctl/plugin";

import { read, settings } from "./HostBill.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "hostbill",
  manual: "https://nmnmcc.github.io/wsctl/docs/moving-in/#from-a-hostbill",
  texts,
  provides: { importers: { hostbill: Importer.make({ settings, read }) } },
});
