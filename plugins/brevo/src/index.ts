/** Brevo, whose list has on it whoever wants news here. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { brevo } from "./Brevo.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "brevo",
  manual: "https://nmnmcc.github.io/wsctl/docs/mail/#newsletters-from-another-program",
  texts,
  provides: { mailingLists: { brevo } },
});
