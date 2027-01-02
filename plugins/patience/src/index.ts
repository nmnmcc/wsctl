/** Late fees and suspensions that wait: for customers who pay, and over weekends. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { regulars } from "./Regulars.ts";
import { texts } from "./texts.ts";
import { weekends } from "./Weekends.ts";

export default Plugin.make({
  name: "patience",
  manual: "https://nmnmcc.github.io/wsctl/docs/billing/#rules-of-your-own",
  texts,
  provides: { deciders: { "regular-customers": regulars, weekends } },
});
