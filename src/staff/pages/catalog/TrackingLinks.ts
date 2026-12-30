/** The links that count who follows them: how many did, and what they ordered then. */
import { Array, HashMap, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Heading } from "#components/Editing";
import { Filter, FilterText } from "#components/Filter";
import { Front } from "#components/Front";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Several } from "#components/Several";
import { Empty } from "#components/Show";
import { Words } from "#components/Words";
import { TrackingLinkId } from "#domain/Ids";
import type { TrackingLinkIncome } from "#domain/TrackingLinks";

import { queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListPromotions } from "./PromotionParts.ts";
import { AddForm, addLayer, blank, offeredIn, TrackingLinkInputs } from "./TrackingLinkForm.ts";

class ListTrackingLinks extends UiHttpApi.QueryService<ListTrackingLinks>()("staff/ListTrackingLinks", {
  ...queries,
  group: "staffTrackingLinks",
  endpoint: "list",
}) {}
class ListTrackingLinkIncomes extends UiHttpApi.QueryService<ListTrackingLinkIncomes>()(
  "staff/ListTrackingLinkIncomes",
  { ...queries, group: "staffTrackingLinks", endpoint: "incomes" },
) {}

const { TrackingLink: page } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Added: { id: TrackingLinkId } });

export const TrackingLinks = Html.component({
  name: "TrackingLinks",
  props: Schema.Struct({ route: StaffRoute.subset(["TrackingLinks"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    links: {
      query: ListTrackingLinks,
      args: ({ props: { route } }) => ({ query: Struct.omit(route.search, ["edit"]) }),
    },
    incomes: {
      query: ListTrackingLinkIncomes,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.may("reports.promotions") ? { query: Struct.omit(route.search, ["edit"]) } : undefined,
    },
    promotions: {
      query: ListPromotions,
      args: ({ props: { route } }) => (route.search.edit === undefined ? undefined : { query: { limit: 200 } }),
    },
  },
})
  .make({
    init: () => null,
    update: { Added: ($, { id }) => $.run(page.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { catalog, titles } = texts;
      const { format, messages } = words;
      const own = catalog.trackingLinks;
      const { before, edit, ...search } = h.props.route.search;
      const add = { label: own.add, href: StaffRoute.TrackingLinks.href({ search: { ...search, edit: "new" } }) };
      const incomes = HashMap.fromIterable(
        Array.map(
          Option.getOrElse(AsyncResult.value(h.queries.incomes), Array.empty<TrackingLinkIncome>),
          (one) => [one.id, one] as const,
        ),
      );
      const broughtBy = (id: TrackingLinkId, figure: "income" | "ordered") =>
        Option.match(HashMap.get(incomes, id), { onNone: () => "–", onSome: (one) => format.money(one[figure]) });
      const isNarrowed = search.search !== undefined || search.promotionId !== undefined;

      return Page(h, {
        props: { title: titles.TrackingLinks },
        view: (heading) =>
          h.section.class("stack").children(
            Heading(h, heading.title(h.h1), add),
            Filter(h, FilterText({ label: own.sought, name: "search", value: search.search })),
            Loaded(h, words, h.queries.links, (links) =>
              h.div.class("stack").children(
                Array.isReadonlyArrayEmpty(links.entries) && before === undefined && !isNarrowed
                  ? Empty(h, { text: texts.frame.none.trackingLinks, add })
                  : Several(
                      h,
                      words,
                      { rows: links.entries, name: ({ name }) => name, actions: false },
                      List(h, words, {
                        label: titles.TrackingLinks,
                        rows: links.entries,
                        name: ({ name }) => name,
                        title: ({ name }) => name,
                        href: ({ id }) => StaffRoute.TrackingLink.href({ params: { id } }),
                        empty: messages.common.notFound,
                        first: { name: catalog.name },
                        columns: [
                          { name: own.target, cell: (_, { target }) => target },
                          { name: titles.Promotion, cell: (_, { code }) => code ?? "–" },
                          {
                            name: own.visitors,
                            isNumber: true,
                            cell: (_, { visitors }) => format.number(visitors),
                          },
                          { name: own.carts, isNumber: true, cell: (_, { carts }) => format.number(carts) },
                          { name: titles.Orders, isNumber: true, cell: (_, { orders }) => format.number(orders) },
                          ...(visit.may("reports.promotions")
                            ? [
                                {
                                  name: own.ordered,
                                  isNumber: true,
                                  cell: (_: unknown, { id }: { readonly id: TrackingLinkId }) =>
                                    broughtBy(id, "ordered"),
                                },
                                {
                                  name: catalog.promotions.income,
                                  isNumber: true,
                                  cell: (_: unknown, { id }: { readonly id: TrackingLinkId }) =>
                                    broughtBy(id, "income"),
                                },
                              ]
                            : []),
                        ],
                      }),
                    ),
                Pager(h, before, links, (more) => StaffRoute.TrackingLinks.href({ search: { ...search, ...more } })),
              ),
            ),
            Front(h, {
              props: { title: edit === undefined ? null : own.add, name: "edit" },
              slots: {
                form:
                  edit === undefined
                    ? null
                    : AddForm(h, {
                        props: { subject: null, initial: blank },
                        onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                        view: (form) =>
                          TrackingLinkInputs(
                            h,
                            words,
                            texts,
                            visit.site,
                            form,
                            offeredIn(h.queries.promotions, null),
                            StaffRoute.TrackingLinks.href({ search }),
                          ),
                      }),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListTrackingLinks.layer, ListTrackingLinkIncomes.layer, ListPromotions.layer, addLayer]));
