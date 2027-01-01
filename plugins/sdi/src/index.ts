/** The Sistema di Interscambio, through which every invoice of a company in Italy goes. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { sdi } from "./Sdi.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "sdi", texts, provides: { invoiceSystems: { sdi } } });
