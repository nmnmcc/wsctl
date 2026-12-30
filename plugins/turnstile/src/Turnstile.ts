/**
 * Turnstile of Cloudflare, which tells people from programs. It stays out of sight unless somebody has to click on it.
 *
 * @see https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
 * @see https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 */
import { Captcha, Setting } from "@nmnmcc/wsctl/plugin";
import { Schema } from "effect";

export const turnstile = Captcha.make({
  settings: Schema.Struct({ siteKey: Setting.Line, secret: Setting.Secret }),
  widget: {
    script: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    name: "turnstile",
    hosts: ["https://challenges.cloudflare.com"],
    options: { appearance: "interaction-only", execution: "execute" },
    opens: "asked",
  },
  open: ({ secret, siteKey }) =>
    Captcha.siteverify({ address: "https://challenges.cloudflare.com/turnstile/v0/siteverify", secret, siteKey }),
});
