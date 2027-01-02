/** What the service that tells people from programs wants to be said on every page where its widget can run. */
import type { Html } from "effect/ui/html";

import type { SiteView } from "#domain/Site";

import { foreign, Prose } from "./Prose.ts";
import type { Wording } from "./Words.ts";

export const CaptchaNotice = <M>(h: Html.H<M>, words: Wording, { captchaNotice }: Pick<SiteView, "captchaNotice">) => {
  const found = captchaNotice === null ? undefined : words.find(captchaNotice);
  return found === undefined
    ? null
    : h.div.class("around").attr("lang", foreign(words, found)).children(Prose(h, found.text));
};
