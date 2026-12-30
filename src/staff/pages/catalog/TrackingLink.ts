/** One link that counts who follows it: when somebody did, what they ordered then, and what that brought in. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Columns } from "#components/Chart";
import { Copyable } from "#components/Copyable";
import { Close, Front } from "#components/Front";
import { Loaded, LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Detail, Figures, Part, PartLink } from "#components/Record";
import { Facts } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { TrackingLinkId } from "#domain/Ids";
import { pageAt } from "#domain/Site";
import type { TrackingLinkUse, TrackingLinkView } from "#domain/TrackingLinks";

import { commands, queries } from "../../Client.ts";
import { RecordLog } from "../../History.ts";
import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListPromotions } from "./PromotionParts.ts";
import { addressOf, EditForm, editLayer, filled, offeredIn, TrackingLinkInputs } from "./TrackingLinkForm.ts";

class GetTrackingLink extends UiHttpApi.QueryService<GetTrackingLink>()("staff/GetTrackingLink", {
  ...queries,
  group: "staffTrackingLinks",
  endpoint: "get",
}) {}
class GetTrackingLinkUse extends UiHttpApi.QueryService<GetTrackingLinkUse>()("staff/GetTrackingLinkUse", {
  ...queries,
  group: "staffTrackingLinks",
  endpoint: "use",
}) {}
class ListLinkedOrders extends UiHttpApi.QueryService<ListLinkedOrders>()("staff/ListLinkedOrders", {
  ...queries,
  group: "staffOrders",
  endpoint: "list",
}) {}
class RemoveTrackingLink extends UiHttpApi.CommandService<RemoveTrackingLink>()("staff/RemoveTrackingLink", {
  ...commands,
  group: "staffTrackingLinks",
  endpoint: "remove",
}) {}

const Menu = More.make("TrackingLinkDeeds", TrackingLinkId, {
  remove: More.doing({
    command: RemoveTrackingLink,
    args: (id: TrackingLinkId) => ({ params: { id } }),
    needs: "catalog.delete",
    backTo: () => StaffRoute.TrackingLinks.href(),
  }),
});

const Message = UiSchema.TaggedEnum({ Saved: {} });

/** As many of its orders are shown. The list of orders has them all. */
const latest = 5;

export const TrackingLink = Html.component({
  name: "TrackingLink",
  props: Schema.Struct({ route: StaffRoute.subset(["TrackingLink"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    link: { query: GetTrackingLink, args: ({ props: { route } }) => ({ params: route.params }) },
    use: {
      query: GetTrackingLinkUse,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.may("reports.promotions") ? { params: route.params } : undefined,
    },
    orders: {
      query: ListLinkedOrders,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Orders") ? { query: { trackingLinkId: route.params.id, limit: latest } } : undefined,
    },
    promotions: {
      query: ListPromotions,
      args: ({ props: { route } }) => (route.search.edit === undefined ? undefined : { query: { limit: 200 } }),
    },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(Close.make({ name: "edit" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { catalog, titles } = texts;
      const { format, messages } = words;
      const own = catalog.trackingLinks;
      const { params, search } = h.props.route;
      const { id } = params;
      const { orders, use } = h.queries;

      const Used = ({ income, ordered, sold, span: { parts, step } }: TrackingLinkUse) => [
        Array.some(parts, ({ visitors }) => visitors > 0) &&
          Part(
            h,
            { title: step === "day" ? own.byDay : own.byMonth },
            Columns(
              h,
              words,
              own.visitors,
              Array.map(parts, ({ from, visitors }) => ({
                label: step === "day" ? format.dayInShort(from) : format.monthInShort(from),
                value: visitors,
                written: format.number(visitors),
              })),
            ),
          ),
        Array.isReadonlyArrayNonEmpty(sold) &&
          Part(
            h,
            { title: own.items },
            Table(h, words, {
              rows: sold,
              key: ({ cycle, extension, product, years }) =>
                `${product === null ? "" : words.translate(product)} ${extension ?? ""} ${cycle ?? ""} ${years ?? ""}`,
              empty: { add: null },
              columns: [
                {
                  name: titles.Product,
                  cell: ({ extension, product }) =>
                    product !== null ? words.translate(product) : extension === null ? "–" : format.host(extension),
                },
                {
                  name: catalog.products.cycle,
                  cell: ({ cycle, years }) =>
                    cycle !== null
                      ? messages.vocabulary.cycle[cycle]
                      : years === null
                        ? "–"
                        : catalog.extensions.years(format.count(years)),
                },
                { name: titles.Orders, isNumber: true, cell: ({ orders: count }) => format.number(count) },
                { name: own.ordered, isNumber: true, cell: (line) => format.money(line.ordered) },
                { name: catalog.promotions.income, isNumber: true, cell: (line) => format.money(line.income) },
              ],
              sums: [
                { label: own.ordered, value: format.money(ordered), isTotal: false },
                { label: catalog.promotions.income, value: format.money(income), isTotal: true },
              ],
            }),
          ),
      ];

      const about = ({ code, days, name, promotionId, slug, target }: TrackingLinkView) =>
        Part(
          h,
          { title: titles.TrackingLink },
          Facts(h, [
            [
              own.address,
              Copyable(h, {
                props: {
                  text: addressOf(visit.site, slug),
                  label: messages.common.copyLink,
                  look: "text",
                  about: name,
                },
              }),
            ],
            [own.target, h.a.attrs({ href: pageAt(visit.site, target), rel: "external noreferrer" }).children(target)],
            [
              titles.Promotion,
              promotionId === null
                ? null
                : h.a.attr("href", StaffRoute.Promotion.href({ params: { id: promotionId } })).children(code),
            ],
            [own.days, format.number(days)],
          ]),
        );

      return LoadedPage(h, words, h.queries.link, (link) => {
        const { carts, name, orders: count, promotionId, visitors } = link;
        const found = Option.getOrNull(AsyncResult.value(use));
        const back = StaffRoute.TrackingLink.href({ params });
        return Page(h, {
          props: { title: name },
          view: (page) =>
            Detail(
              h,
              {
                title: page.title(h.h1),
                actions: [
                  Menu(h, {
                    props: {
                      subject: id,
                      shown: 1,
                      entries: [
                        visit.may("catalog.change") && {
                          label: messages.common.edit,
                          icon: "edit",
                          isMain: true,
                          href: StaffRoute.TrackingLink.href({ params, search: { edit: "link" } }),
                        },
                        {
                          name: "remove",
                          label: messages.common.remove,
                          icon: "delete",
                          isBad: true,
                          doubt: { question: catalog.question(name), consequence: own.consequence },
                        },
                      ],
                    },
                  }),
                ],
                figures: Figures(h, [
                  [own.visitors, format.number(visitors)],
                  [own.carts, format.number(carts)],
                  [titles.Orders, format.number(count)],
                  [own.paid, found && format.number(found.paid)],
                  [own.ordered, found && format.money(found.ordered)],
                  [catalog.promotions.income, found && format.money(found.income)],
                ]),
                aside: [about(link)],
              },
              visit.may("reports.promotions") &&
                Loaded(h, words, use, (known) => h.div.class("stack stack-l").children(...Used(known))),
              visit.sees("Orders") &&
                count > 0 &&
                Part(
                  h,
                  {
                    title: titles.Orders,
                    more: PartLink(h, words, {
                      href: StaffRoute.Orders.href({ search: { trackingLinkId: id } }),
                      label: messages.common.seeAll,
                      of: titles.Orders,
                    }),
                  },
                  Loaded(h, words, orders, ({ entries }) =>
                    Table(h, words, {
                      rows: entries,
                      key: (order) => order.id,
                      empty: { text: messages.common.none, add: null },
                      columns: [
                        {
                          name: titles.Order,
                          cell: (order) =>
                            h.a
                              .attr("href", StaffRoute.Order.href({ params: { id: order.id } }))
                              .children(order.number),
                        },
                        { name: titles.Customer, cell: ({ customer }) => CustomerLink(h, words, visit, customer) },
                        { name: texts.sales.orderedOn, cell: ({ placedOn }) => format.day(placedOn) },
                        {
                          name: catalog.charges.amount,
                          isNumber: true,
                          cell: ({ total }) => format.money(total),
                        },
                      ],
                    }),
                  ),
                ),
              visit.sees("Log") && RecordLog(h, { props: { id } }),
              Front(h, {
                props: { title: search.edit === undefined ? null : own.edit, name: "edit" },
                slots: {
                  form:
                    search.edit === undefined
                      ? null
                      : EditForm(h, {
                          props: { subject: id, initial: filled(link) },
                          onEmit: { Sent: () => Message.Saved() },
                          view: (form) =>
                            TrackingLinkInputs(
                              h,
                              words,
                              texts,
                              visit.site,
                              form,
                              offeredIn(h.queries.promotions, promotionId),
                              back,
                            ),
                        }),
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetTrackingLink.layer,
      GetTrackingLinkUse.layer,
      ListLinkedOrders.layer,
      ListPromotions.layer,
      RemoveTrackingLink.layer,
      editLayer,
      Close.layer,
    ]),
  );
