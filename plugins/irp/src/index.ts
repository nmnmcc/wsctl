/** The Invoice Registration Portals of India, which give each invoice to a business its reference number. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { irp } from "./Irp.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "irp", texts, provides: { invoiceSystems: { irp } } });
