/** A system of the operator's own. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { ownSystem } from "./OwnSystem.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "own-system", texts, provides: { panels: { "own-system": ownSystem } } });
