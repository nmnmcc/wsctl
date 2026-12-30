/** Articles of the help on what somebody is about to write, as some of it is answered there already. */
import { Array, Option, Schema, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { foreign } from "#components/Prose";
import { Words } from "#components/Words";
import { mostWanted } from "#domain/Content";

import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { FindArticles } from "../content/Sections.ts";

/** More of them would stand in the way of what is to be written. */
const most = 3;

export const RelatedArticles = Html.component({
  name: "RelatedArticles",
  props: Schema.Struct({ subject: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: FindArticles,
      args: ({ props: { subject }, reads: { words } }) => {
        const search = String.trim(String.slice(0, mostWanted)(String.trim(subject)));
        return search === "" ? undefined : { query: { search, language: words.language } };
      },
      debounce: "500 millis",
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      // Whoever writes needs none of them, so nothing is said where they cannot be asked for.
      const articles = Option.match(AsyncResult.value(h.queries.found), {
        onNone: Array.empty,
        onSome: (found) => Array.take(found.articles, most),
      });
      return h.div.attr("aria-live", "polite").children(
        Array.isReadonlyArrayNonEmpty(articles) &&
          h.nav
            .attr("aria-label", texts.content.help.related)
            .class("stack stack-s")
            .children(
              h.span.class("small faint").children(texts.content.help.related),
              ...Array.map(articles, ({ id, slug, title }) =>
                h.div.key(id).children(
                  h.a
                    .attrs({
                      href: CustomerRoute.Article.href({ params: { slug } }),
                      // What is written stays as it is meanwhile.
                      target: "_blank",
                      lang: foreign(words, title),
                    })
                    .children(title.text),
                ),
              ),
            ),
      );
    },
  })
  .pipe(Component.provide(FindArticles.layer));
