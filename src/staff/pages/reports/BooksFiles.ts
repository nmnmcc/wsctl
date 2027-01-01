/** The files of the books for any days, for whoever needs others than whole months. */
import { Array, Option, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Loaded } from "#components/Loaded";
import { SpanViews } from "#components/SpanViews";
import { Words } from "#components/Words";
import { addressIn } from "#domain/Site";
import { SpanFilter, spanOf } from "#domain/Spans";

import { addresses, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

export class GetBooks extends UiHttpApi.QueryService<GetBooks>()("staff/GetBooks", {
  ...queries,
  group: "reports",
  endpoint: "books",
}) {}

export class ListExports extends UiHttpApi.QueryService<ListExports>()("staff/ListBooksExports", {
  ...queries,
  group: "reports",
  endpoint: "booksExports",
}) {}

export const BooksFiles = Html.component({
  name: "BooksFiles",
  props: SpanFilter,
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    books: { query: GetBooks, args: ({ props }) => ({ query: props }) },
    exports: { query: ListExports, args: ({ props }) => ({ query: props }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { books: own } = texts.reports;
      const { from, until } = h.props;
      const span = spanOf(h.props, words.today);
      const exports = Option.getOrElse(AsyncResult.value(h.queries.exports), Array.empty);
      const seesCustomers = visit.may("customers");
      const file = (label: string, href: string) =>
        LinkButton(h, { label, icon: "download", href: addressIn(visit.site, href) }).attrs({
          rel: "external",
          download: "",
        });
      return h.div.class("stack stack-l").children(
        h.div
          .class("stack stack-s")
          .children(
            SpanViews(h, { props: { span, from, until, today: words.today } }),
            h.p.class("faint").children(words.format.span(span)),
          ),
        Loaded(h, words, h.queries.books, ({ datev, hasDebtors, hasDocuments, isSetUp }) =>
          h.div.class("stack").children(
            h.div
              .class("row")
              .children(
                isSetUp && file(own.journal, addresses.reports.journal({ query: h.props })),
                datev === "ready" && file(own.datev, addresses.reports.datev({ query: h.props })),
                datev === "ready" &&
                  hasDebtors &&
                  seesCustomers &&
                  file(own.datevDebtors, addresses.reports.datevDebtors({ query: h.props })),
                datev === "ready" &&
                  hasDocuments &&
                  file(own.datevDocuments, addresses.reports.datevDocuments({ query: h.props })),
                ...Array.map(seesCustomers ? exports : [], ({ label, program }) =>
                  file(words.translate(label), addresses.reports.booksExport({ params: { program }, query: h.props })),
                ),
              ),
            h.p
              .class("faint small")
              .children(
                isSetUp
                  ? { ready: own.left, not_set_up: own.datevNotSetUp, two_years: own.datevTwoYears }[datev]
                  : own.notSetUp,
              ),
            ...pipe(
              Array.filter(exports, ({ omissions }) => omissions > 0),
              Array.map(({ label, omissions, program }) =>
                h.p
                  .key(program)
                  .class("faint small")
                  .children(own.omitted(words.format.count(omissions), words.translate(label))),
              ),
            ),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide([GetBooks.layer, ListExports.layer]));
