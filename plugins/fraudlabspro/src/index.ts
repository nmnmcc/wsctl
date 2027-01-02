/** FraudLabs Pro, which says whether an order looks like a fraud. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { fraudlabspro } from "./FraudLabsPro.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "fraudlabspro", texts, provides: { assessors: { fraudlabspro } } });
