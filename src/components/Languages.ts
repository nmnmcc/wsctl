/** The same page in the other languages, each by its own name. The server remembers the choice. */
import { Array } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { endonyms, Language } from "#domain/Language";

import { choosing, staying } from "./Searching.ts";
import type { Wording } from "./Words.ts";

/** The names of the languages on offer and of the one of the page, of which the others can be chosen. */
export const InEachLanguage = <M, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  { language, messages }: Wording,
  offered: ReadonlyArray<Language>,
  way: (other: Language) => C,
) =>
  h.nav
    .class("languages")
    .attr("aria-label", messages.common.language)
    .children(
      h.ul.children(
        ...Array.map(
          Array.filter(Language.literals, (one) => one === language || Array.contains(offered, one)),
          (other) =>
            h.li
              .key(other)
              .attr("lang", other)
              .children(
                other === language ? h.span.attr("aria-current", "true").children(endonyms[other]) : way(other),
              ),
        ),
      ),
    );

export const Languages = <M>(
  h: Html.H<M>,
  words: Wording,
  path: string,
  offered: ReadonlyArray<Language>,
  chosen: (other: Language) => M,
) =>
  InEachLanguage(h, words, offered, (other) =>
    staying(h.a, () => chosen(other))
      // Before the scripts have started, the server makes the page in the other one.
      .attrs({ rel: "external", href: choosing(path, "language", other), hreflang: other })
      .children(endonyms[other]),
  );
