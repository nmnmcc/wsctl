/** Moneybird, a program for accounting in the Netherlands. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { moneybird } from "./Moneybird.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "moneybird", texts, provides: { bookkeepers: { moneybird } } });
