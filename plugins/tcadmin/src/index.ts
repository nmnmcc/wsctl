/** The panel TCAdmin, in its third version. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { tcadmin } from "./TCAdmin.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "tcadmin", texts, provides: { panels: { tcadmin } } });
