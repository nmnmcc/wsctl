/** hCaptcha, which tells people from programs. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { hcaptcha } from "./HCaptcha.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "hcaptcha",
  manual: "https://nmnmcc.github.io/wsctl/docs/security/#people-and-programs",
  texts,
  provides: { captchas: { hcaptcha } },
});
