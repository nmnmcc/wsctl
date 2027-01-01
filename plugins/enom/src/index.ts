/** Domains at Enom. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { enom } from "./Enom.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "enom", texts, provides: { registrars: { enom } } });
