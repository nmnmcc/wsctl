/** Duo as a second step of signing in. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { duo } from "./Duo.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "duo", texts, provides: { secondSteps: { duo } } });
