/** The UID register, which says whether a company in Switzerland is registered for VAT. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { texts } from "./texts.ts";
import { uid } from "./Uid.ts";

export default Plugin.make({ name: "uid", texts, provides: { authorities: { uid } } });
