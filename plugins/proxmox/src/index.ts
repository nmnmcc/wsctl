/** Virtual machines and containers of Proxmox VE. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { proxmox } from "./Proxmox.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "proxmox",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#proxmox-ve",
  texts,
  provides: { panels: { proxmox } },
});
