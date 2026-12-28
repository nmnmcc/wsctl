/** Articles of the help that may answer a question before it is sent, while somebody writes what it is about. */
import { Array, Option, pipe, Schema, String } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { foreign } from "#components/Prose";
import { Words } from "#components/Words";

import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { FindArticles } from "../content/Sections.ts";

/** More than these are read by nobody who is about to write. */
const few = 3;

/** With less than this nobody has said yet what it is about. */
const enough = 4;

export const Suggested = Html.component({
  name: "Suggested",
  props: Schema.Struct({ subject: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: FindArticles,
      args: ({ props: { subject }, reads: { words } }) => {
        const search = String.takeLeft(100)(String.trim(subject));
        return search.length < enough ? undefined : { query: { search, language: words.language } };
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
      const articles = pipe(
        AsyncResult.value(h.queries.found),
        Option.match({ onNone: Array.empty, onSome: ({ articles: found }) => Array.take(found, few) }),
      );
      return h.div.attr("aria-live", "polite").children(
        Array.isReadonlyArrayNonEmpty(articles) &&
          h.div.class("stack stack-s").children(
            h.p.class("small faint").children(texts.support.question.articles),
            h.ul.class("lines").children(
              ...Array.map(articles, ({ id, slug, title }) =>
                h.li.key(id).children(
                  // What is written already stays where it is.
                  h.a
                    .attrs({
                      href: CustomerRoute.Article.href({ params: { slug } }),
                      target: "_blank",
                      lang: foreign(words, title),
                    })
                    .children(title.text),
                ),
              ),
            ),
          ),
      );
    },
  })
  .pipe(Component.provide(FindArticles.layer));
