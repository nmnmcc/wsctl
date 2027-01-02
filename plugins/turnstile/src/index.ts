/** Cloudflare Turnstile, which tells people from programs. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { texts } from "./texts.ts";
import { turnstile } from "./Turnstile.ts";

export default Plugin.make({
  name: "turnstile",
  manual: "https://nmnmcc.github.io/wsctl/docs/security/#people-and-programs",
  texts,
  provides: { captchas: { turnstile } },
});
