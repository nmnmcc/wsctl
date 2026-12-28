/** The unpaid invoices whose services the draft, or an older version of the rules, would have suspended on another day. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { IconButton } from "#components/Button";
import { Part } from "#components/Record";
import { Day } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { InvoiceId } from "#domain/Ids";
import { VersionNumber } from "#domain/SettingsVersions";

import { queries } from "../../Client.ts";
import { CustomerLink, InvoiceNumber, serviceTitle } from "../../Links.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class ListMovedSuspensions extends UiHttpApi.QueryService<ListMovedSuspensions>()("staff/ListMovedSuspensions", {
  ...queries,
  group: "staffBilling",
  endpoint: "movedSuspensions",
}) {}

const Message = UiSchema.TaggedEnum({
  /** To the part of the list that begins after an invoice. */
  Onward: { after: InvoiceId },
  Back: {},
});

export const MovedSuspensions = Html.component({
  name: "MovedSuspensions",
  /** The version whose rules they would be, or null for those of the draft. */
  props: Schema.Struct({ version: Schema.NullOr(VersionNumber) }),
  /** After which invoices the parts begin that were gone through, and the one that is shown. */
  model: Schema.Array(InvoiceId),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    moved: {
      query: ListMovedSuspensions,
      args: ({ model, props: { version } }) => ({
        query: {
          ...Option.match(Array.last(model), { onNone: () => ({}), onSome: (before) => ({ before }) }),
          ...(version === null ? {} : { version }),
        },
      }),
    },
  },
})
  .make({
    init: () => [],
    update: { Onward: ($, { after }) => [...$.model, after], Back: ($) => Array.dropRight($.model, 1) },
    view: (h, model) => {
      const { texts, visit, words } = h.reads;
      const { setup, titles } = texts;
      const own = setup.settings.flow;
      const { common } = words.messages;
      const { entries, isLast } = Option.getOrElse(AsyncResult.value(h.queries.moved), () => ({
        entries: [],
        isLast: true,
      }));
      const next = isLast ? Option.none() : Option.map(Array.last(entries), ({ id }) => id);
      return (
        h.div
          .class("card")
          // Most drafts leave the suspensions as they are.
          .attr("hidden", Array.isReadonlyArrayEmpty(entries) ? "" : undefined)
          .children(
            Part(
              h,
              { title: own.moved },
              Table(h, words, {
                rows: entries,
                empty: { add: null },
                key: ({ id }) => id,
                columns: [
                  { name: titles.Invoice, cell: (invoice) => InvoiceNumber(h, words, visit, invoice) },
                  { name: titles.Customer, cell: ({ customer }) => CustomerLink(h, words, visit, customer) },
                  {
                    name: own.lanes.services,
                    cell: ({ services }) =>
                      words.format.list(Array.map(services, (service) => serviceTitle(words, texts, service))),
                  },
                  {
                    name: own.oldDay,
                    isNumber: true,
                    cell: ({ now }) => (now === null ? setup.never : Day(h, words, now)),
                  },
                  {
                    name: own.newDay,
                    isNumber: true,
                    cell: ({ drafted }) => h.strong(drafted === null ? setup.never : Day(h, words, drafted)),
                  },
                ],
              }),
              (Array.isReadonlyArrayNonEmpty(model) || Option.isSome(next)) &&
                h.nav
                  .class("pager")
                  .attr("aria-label", common.pages.label)
                  .children(
                    IconButton(h, {
                      label: common.pages.previous,
                      icon: "left",
                      isOff: Array.isReadonlyArrayEmpty(model),
                      onPress: Message.Back(),
                    }),
                    Option.match(next, {
                      onNone: () => IconButton(h, { label: common.pages.next, icon: "right", isOff: true }),
                      onSome: (after) =>
                        IconButton(h, { label: common.pages.next, icon: "right", onPress: Message.Onward({ after }) }),
                    }),
                  ),
            ),
          )
      );
    },
  })
  .pipe(Component.provide([ListMovedSuspensions.layer]));
