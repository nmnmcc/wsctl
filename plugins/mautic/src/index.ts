/** Mautic, whose segment has in it whoever wants news here. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { mautic } from "./Mautic.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "mautic",
  manual: "https://nmnmcc.github.io/wsctl/docs/mail/#newsletters-from-another-program",
  texts,
  provides: { mailingLists: { mautic } },
});
