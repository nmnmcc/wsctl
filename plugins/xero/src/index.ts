/** Xero, a program for accounting that reads invoices from files. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { texts } from "./texts.ts";
import { xero } from "./Xero.ts";

export default Plugin.make({ name: "xero", texts, provides: { exporters: { xero } } });
