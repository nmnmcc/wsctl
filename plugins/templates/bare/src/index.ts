/** What the plugin brings, which is nothing yet. Each kind of module has a name of its own in `provides`. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { texts } from "./texts.ts";

export default Plugin.make({ name: "acme", texts, provides: {} });
