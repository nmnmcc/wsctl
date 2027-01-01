/** The Brønnøysund registers, which say whether a company in Norway is registered for VAT. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { brreg } from "./Brreg.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "brreg", texts, provides: { authorities: { brreg } } });
