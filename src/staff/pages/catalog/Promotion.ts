/** One promotion: what it takes off and to whom, when it was used, for what, and what that brought in. */
import { Array, Number, Option, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import { Loaded, LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Detail, Figures, Part } from "#components/Record";
import { Facts } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import { type ProductId, PromotionId } from "#domain/Ids";
import type { PromotionUse, PromotionView } from "#domain/Promotions";
import type { SiteView } from "#domain/Site";

import { commands, queries } from "../../Client.ts";
import { RecordLog } from "../../History.ts";
import { StaffRoute } from "../../routes.ts";
import { taken } from "../../Taken.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetCatalogChoices, ListProducts } from "./Parts.ts";
import { GetPromotion } from "./PromotionForm.ts";
import { lastingOf, periodOf, PromotionState, subjectOf } from "./PromotionParts.ts";
import { latest, LatestOrders, SoldTable, Span } from "./UseParts.ts";

class GetPromotionUse extends UiHttpApi.QueryService<GetPromotionUse>()("staff/GetPromotionUse", {
  ...queries,
  group: "catalog",
  endpoint: "promotionUse",
}) {}
class ListPromotedOrders extends UiHttpApi.QueryService<ListPromotedOrders>()("staff/ListPromotedOrders", {
  ...queries,
  group: "staffOrders",
  endpoint: "list",
}) {}
class StopPromotion extends UiHttpApi.CommandService<StopPromotion>()("staff/StopPromotion", {
  ...commands,
  group: "catalog",
  endpoint: "stopPromotion",
}) {}
class RemovePromotion extends UiHttpApi.CommandService<RemovePromotion>()("staff/RemovePromotion", {
  ...commands,
  group: "catalog",
  endpoint: "removePromotion",
}) {}

const Menu = More.make("PromotionDeeds", PromotionId, {
  stop: More.doing({
    command: StopPromotion,
    args: (id) => ({ params: { id }, payload: { isStopped: true } }),
    needs: "catalog.change",
  }),
  resume: More.doing({
    command: StopPromotion,
    args: (id) => ({ params: { id }, payload: { isStopped: false } }),
    needs: "catalog.change",
  }),
  remove: More.doing({
    command: RemovePromotion,
    args: (id) => ({ params: { id } }),
    needs: "catalog.delete",
    backTo: () => StaffRoute.Promotions.href(),
  }),
});

/** The link that brings the code into the store, to what it is for. A change of a service is ordered where that is. */
const linkWith = ({ url }: Pick<SiteView, "url">, { code, subject }: PromotionView): string | null => {
  const search = { promotion: code };
  return subject._tag === "Changes"
    ? null
    : new URL(
        subject._tag === "Products"
          ? CustomerRoute.Store.href({ search })
          : CustomerRoute.DomainSearch.href({ search }),
        url,
      ).href;
};

export const Promotion = Html.component({
  name: "Promotion",
  props: Schema.Struct({ route: StaffRoute.subset(["Promotion"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    promotion: { query: GetPromotion, args: ({ props: { route } }) => ({ params: route.params }) },
    products: { query: ListProducts, args: () => ({}) },
    choices: { query: GetCatalogChoices, args: () => ({}) },
    use: {
      query: GetPromotionUse,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.may("reports.promotions") ? { params: route.params } : undefined,
    },
    orders: {
      query: ListPromotedOrders,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Orders") ? { query: { promotionId: route.params.id, limit: latest } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { catalog, titles } = texts;
      const { format, messages } = words;
      const own = catalog.promotions;
      const { choices, orders, products, promotion: wanted, use } = h.queries;

      const Used = ({ income, off, sold, span }: PromotionUse) => [
        Span(h, words, span, { ...own, label: titles.Orders, countOf: ({ orders: count }) => count }),
        Part(
          h,
          { title: own.items },
          SoldTable(h, words, texts, { income, sold }, { name: own.given, all: off, of: (line) => line.off }),
        ),
      ];

      const conditions = (promotion: PromotionView) => {
        const namesOf = (ids: ReadonlyArray<ProductId>) =>
          Array.flatMap(Option.getOrElse(AsyncResult.value(products), Array.empty), ({ id, name }) =>
            Array.contains(ids, id) ? [words.translate(name)] : [],
          );
        const { minimum, needs, needsPresent } = promotion;
        const groups = Array.filter(
          Option.match(AsyncResult.value(choices), {
            onNone: () => [],
            onSome: ({ customerGroups }) => customerGroups,
          }),
          ({ id }) => Array.contains(promotion.groups, id),
        );
        const { yes } = messages.common;
        const link = linkWith(visit.site, promotion);
        return Part(
          h,
          { title: own.limits },
          Facts(h, [
            [own.appliesTo, subjectOf(words, catalog, promotion.subject, namesOf(promotion.products))],
            [
              own.cycles,
              Array.isReadonlyArrayEmpty(promotion.cycles)
                ? null
                : format.list(Array.map(promotion.cycles, (cycle) => messages.vocabulary.cycle[cycle])),
            ],
            [
              own.minimum,
              minimum === null
                ? null
                : format.list(
                    Array.flatMap(visit.site.currencies, (currency) =>
                      Option.toArray(
                        Option.map(Record.get(minimum, currency.code), (amount) => format.money({ amount, currency })),
                      ),
                    ),
                  ),
            ],
            [own.needs, Array.isReadonlyArrayEmpty(needs) ? null : format.list(namesOf(needs))],
            [own.needsPresent, Array.isReadonlyArrayNonEmpty(needs) && needsPresent ? yes : null],
            [
              titles.CustomerGroups,
              Array.isReadonlyArrayEmpty(groups) ? null : format.list(Array.map(groups, ({ name }) => name)),
            ],
            [own.oncePerCustomer, promotion.oncePerCustomer ? yes : null],
            [own.newCustomersOnly, promotion.newCustomersOnly ? yes : null],
            [own.presentCustomersOnly, promotion.presentCustomersOnly ? yes : null],
            [own.notes, promotion.notes === "" ? null : promotion.notes],
            // Whoever follows it has the code in the cart.
            [
              own.link,
              link === null
                ? null
                : Copyable(h, {
                    props: {
                      text: link,
                      label: words.messages.common.copyLink,
                      look: "text",
                      about: promotion.code,
                    },
                  }),
            ],
          ]),
        );
      };

      const refused = ({ refusals }: PromotionUse) =>
        Array.isReadonlyArrayNonEmpty(refusals) &&
        Part(
          h,
          { title: own.refused },
          Table(h, words, {
            rows: refusals,
            key: ({ rule }) => rule,
            empty: { add: null },
            columns: [
              { name: own.reason, cell: ({ rule }) => messages.rule[rule] },
              { name: own.times, isNumber: true, cell: ({ times }) => format.number(times) },
            ],
          }),
        );

      return LoadedPage(h, words, wanted, (promotion) => {
        const { code, id, maxUses, standing, uses } = promotion;
        const lasting = lastingOf(words, catalog, promotion);
        const found = Option.getOrNull(AsyncResult.value(use));
        const mayChange = visit.may("catalog.change");
        return Page(h, {
          props: { title: code },
          view: (page) =>
            Detail(
              h,
              {
                title: page.title(h.h1),
                state: PromotionState(h, catalog, standing),
                actions: [
                  Menu(h, {
                    props: {
                      subject: id,
                      shown: 2,
                      entries: [
                        mayChange && {
                          label: messages.common.edit,
                          icon: "edit",
                          isMain: true,
                          href: StaffRoute.EditPromotion.href({ params: { id } }),
                        },
                        standing === "stopped"
                          ? { name: "resume", label: own.resume, icon: "renew" }
                          : standing === "running" || standing === "planned"
                            ? {
                                name: "stop",
                                label: own.end,
                                icon: "pause",
                                doubt: { question: own.endQuestion(code), consequence: own.endConsequence },
                              }
                            : false,
                        mayChange && {
                          label: catalog.products.duplicate,
                          icon: "copy",
                          href: StaffRoute.NewPromotion.href({ search: { from: id } }),
                        },
                        uses === 0 && {
                          name: "remove",
                          label: messages.common.remove,
                          icon: "delete",
                          isBad: true,
                          doubt: { question: catalog.question(code), consequence: catalog.consequence },
                        },
                      ],
                    },
                  }),
                ],
                figures: Figures(h, [
                  [
                    own.discount,
                    h.div.children(
                      h.div(taken(words, catalog, visit.site.currencies, promotion.discount)),
                      lasting !== null && h.div.class("faint small").children(lasting),
                    ),
                  ],
                  [own.period, periodOf(words, catalog, promotion)],
                  [
                    own.uses,
                    maxUses === null ? format.number(uses) : own.usesOf(format.number(uses), format.number(maxUses)),
                  ],
                  [own.income, found && format.money(found.income)],
                  [own.given, found && format.money(found.off)],
                  [
                    own.refused,
                    found === null || Array.isReadonlyArrayEmpty(found.refusals)
                      ? null
                      : format.number(Number.sumAll(Array.map(found.refusals, Struct.get("times")))),
                  ],
                  [own.renewing, found === null || !promotion.recurring ? null : format.number(found.renewing)],
                ]),
                aside: [conditions(promotion), found !== null && refused(found)],
              },
              visit.may("reports.promotions") &&
                Loaded(h, words, use, (known) => h.div.class("stack stack-l").children(...Used(known))),
              visit.sees("Orders") && uses > 0 && LatestOrders(h, words, texts, visit, orders, { promotionId: id }),
              visit.sees("Log") && RecordLog(h, { props: { id } }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetPromotion.layer,
      ListProducts.layer,
      GetCatalogChoices.layer,
      GetPromotionUse.layer,
      ListPromotedOrders.layer,
      StopPromotion.layer,
      RemovePromotion.layer,
    ]),
  );
