/** Which terms of service somebody has accepted, and where exactly those are still read. */
import type { Html } from "effect/ui/html";

import type { AcceptedTerms } from "#domain/TermsOfService";

import type { Wording } from "./Words.ts";

/** Nothing for what was ordered without terms, or by staff. */
export const TermsLink = <M>(h: Html.H<M>, { format, messages }: Wording, accepted: AcceptedTerms | null) => {
  if (accepted === null) return null;
  const { terms } = messages;
  const { publishedAt, url } = accepted;
  return h.a
    .attrs({ href: url, target: "_blank" })
    .children(publishedAt === null ? terms.elsewhere : terms.version(format.day(format.dayOf(publishedAt))));
};

/** The same with when that was, where nothing else says it. */
export const TermsAccepted = <M>(h: Html.H<M>, words: Wording, accepted: AcceptedTerms | null) =>
  accepted === null
    ? null
    : h.div(
        TermsLink(h, words, accepted),
        h.div.class("faint small").children(words.messages.terms.accepted(words.format.instant(accepted.acceptedAt))),
      );
