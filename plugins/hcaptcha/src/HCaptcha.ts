/**
 * hCaptcha, which tells people from programs. It stays out of sight unless it is in doubt, and then shows pictures above the page.
 *
 * @see https://docs.hcaptcha.com/invisible
 * @see https://docs.hcaptcha.com/#verify-the-user-response-server-side
 */
import { Captcha, Setting } from "@nmnmcc/wsctl/plugin";
import { Schema } from "effect";

export const hcaptcha = Captcha.make({
  settings: Schema.Struct({ siteKey: Setting.Line, secret: Setting.Secret }),
  widget: {
    script: "https://js.hcaptcha.com/1/api.js?render=explicit",
    name: "hcaptcha",
    hosts: ["https://hcaptcha.com", "https://*.hcaptcha.com"],
    options: { size: "invisible" },
    opens: "itself",
  },
  open: ({ secret, siteKey }) =>
    Captcha.siteverify({ address: "https://api.hcaptcha.com/siteverify", secret, siteKey }),
});
