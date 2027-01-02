/** Everything that a Clientexec knows, for whoever moves to wsctl. */
import { Importer, Plugin } from "@nmnmcc/wsctl/plugin";

import { settings } from "./Asking.ts";
import { read } from "./Clientexec.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "clientexec",
  manual: "https://nmnmcc.github.io/wsctl/docs/moving-in/#from-a-clientexec",
  texts,
  provides: { importers: { clientexec: Importer.make({ settings, read }) } },
});
