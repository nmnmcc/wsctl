/** Domains at ResellerClub and the other companies that sell through LogicBoxes. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { logicboxes } from "./LogicBoxes.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "logicboxes",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#resellerclub-and-others-on-logicboxes",
  texts,
  // All of them are one system at one address, which knows by the account whose it is.
  provides: {
    registrars: {
      resellerclub: logicboxes,
      netearthone: logicboxes,
      resellbiz: logicboxes,
      resellercamp: logicboxes,
      stargate: logicboxes,
      logicboxes,
    },
  },
});
