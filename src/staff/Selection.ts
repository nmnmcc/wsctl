/**
 * Says that the link that led to a list has narrowed it down, and leads to the whole of it. If that is to what one
 * customer has, it says whose it is and leads back to them.
 */
import { Array, Option, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import { CustomerId } from "#domain/Ids";

import { CustomerLink } from "./Links.ts";
import { GetCustomer } from "./pages/customers/Frame.ts";
import { Texts } from "./Texts.ts";
import { Visit } from "./Visit.ts";

export const Selection = Html.component({
  name: "Selection",
  props: Schema.Struct({
    /** Whose things the list has. */
    customerId: Schema.optional(CustomerId),
    /** What else the list is narrowed down to, such as a server. */
    by: Schema.optional(Schema.Array(Schema.UndefinedOr(Schema.String))),
    /** The whole list. */
    whole: Schema.String,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    customer: {
      query: GetCustomer,
      args: ({ props: { customerId }, reads: { visit } }) =>
        customerId !== undefined && visit.sees("Customer") ? { params: { id: customerId } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { by = [], customerId, whole } = h.props;
      const { selection } = texts.sales;
      if (!Array.some([customerId, ...by], Predicate.isNotUndefined)) return h.span.attr("hidden", "");
      const customer = Option.getOrNull(AsyncResult.value(h.queries.customer));
      return Notice(
        h,
        "info",
        customer === null
          ? h.span(selection.text)
          : h.span.class("row").children(h.span(texts.titles.Customer), CustomerLink(h, words, visit, customer)),
        h.a.attr("href", whole).children(selection.all),
      );
    },
  })
  .pipe(Component.provide(GetCustomer.layer));
