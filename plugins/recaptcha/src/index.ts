/** reCAPTCHA, which tells people from programs. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { recaptcha } from "./ReCaptcha.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "recaptcha",
  manual: "https://nmnmcc.github.io/wsctl/docs/security/#people-and-programs",
  texts,
  provides: { captchas: { recaptcha } },
});
