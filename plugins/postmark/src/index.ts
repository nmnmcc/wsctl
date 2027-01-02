/** Postmark, which delivers emails that it is handed over HTTPS. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { postmark } from "./Postmark.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "postmark",
  manual: "https://nmnmcc.github.io/wsctl/docs/mail/#without-a-mail-server",
  texts,
  provides: { relays: { postmark } },
});
