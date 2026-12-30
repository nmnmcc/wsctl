/**
 * reCAPTCHA of Google, which tells people from programs, as the box that people tick. It is asked at recaptcha.net, which is
 * reached also where google.com is not.
 *
 * @see https://developers.google.com/recaptcha/docs/display
 * @see https://developers.google.com/recaptcha/docs/verify
 * @see https://developers.google.com/recaptcha/docs/faq
 */
import { Captcha, Setting } from "@nmnmcc/wsctl/plugin";
import { Schema } from "effect";

export const recaptcha = Captcha.make({
  settings: Schema.Struct({ siteKey: Setting.Line, secret: Setting.Secret }),
  widget: {
    script: "https://www.recaptcha.net/recaptcha/api.js?render=explicit",
    name: "grecaptcha",
    hosts: [
      "https://www.recaptcha.net",
      "https://recaptcha.net",
      "https://www.gstatic.com",
      "https://www.gstatic.cn",
      "https://www.google.com",
      "https://recaptcha.google.com",
    ],
    options: {},
    opens: "always",
  },
  open: ({ secret, siteKey }) =>
    Captcha.siteverify({ address: "https://www.recaptcha.net/recaptcha/api/siteverify", secret, siteKey }),
});
