/** TaxJar, which knows the sales tax of each address in the United States, and files the returns. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { taxjar } from "./TaxJar.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "taxjar", texts, provides: { taxServices: { taxjar } } });
