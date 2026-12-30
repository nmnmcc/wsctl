/** One bundle: what is in it, what it costs, when it was ordered, and what that brought in. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import { Loaded, LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { beginningOf } from "#components/Prose";
import { Detail, Figures, Part } from "#components/Record";
import { Facts } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import type { BundleUse, BundleView } from "#domain/Bundles";
import { BundleId } from "#domain/Ids";
import { counted } from "#localization/Counted";

import { commands, queries } from "../../Client.ts";
import { RecordLog } from "../../History.ts";
import { StaffRoute } from "../../routes.ts";
import { taken } from "../../Taken.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { optionTexts } from "../sales/Differences.ts";
import { GetBundle } from "./BundleForm.ts";
import { TriedBundle } from "./BundleTrial.ts";
import { domainsOf, periodOf, PromotionState } from "./PromotionParts.ts";
import { latest, LatestOrders, SoldTable, Span } from "./UseParts.ts";

class GetBundleUse extends UiHttpApi.QueryService<GetBundleUse>()("staff/GetBundleUse", {
  ...queries,
  group: "staffBundles",
  endpoint: "use",
}) {}
class ListBundleOrders extends UiHttpApi.QueryService<ListBundleOrders>()("staff/ListBundleOrders", {
  ...queries,
  group: "staffOrders",
  endpoint: "list",
}) {}
class StopBundle extends UiHttpApi.CommandService<StopBundle>()("staff/StopBundle", {
  ...commands,
  group: "staffBundles",
  endpoint: "stop",
}) {}
class RemoveBundle extends UiHttpApi.CommandService<RemoveBundle>()("staff/RemoveBundle", {
  ...commands,
  group: "staffBundles",
  endpoint: "remove",
}) {}

const Menu = More.make("BundleDeeds", BundleId, {
  stop: More.doing({
    command: StopBundle,
    args: (id) => ({ params: { id }, payload: { isStopped: true } }),
    needs: "catalog.change",
  }),
  resume: More.doing({
    command: StopBundle,
    args: (id) => ({ params: { id }, payload: { isStopped: false } }),
    needs: "catalog.change",
  }),
  remove: More.doing({
    command: RemoveBundle,
    args: (id) => ({ params: { id } }),
    needs: "catalog.delete",
    backTo: () => StaffRoute.Bundles.href(),
  }),
});

export const Bundle = Html.component({
  name: "Bundle",
  props: Schema.Struct({ route: StaffRoute.subset(["Bundle"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    bundle: { query: GetBundle, args: ({ props: { route } }) => ({ params: route.params }) },
    use: {
      query: GetBundleUse,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.may("reports.promotions") ? { params: route.params } : undefined,
    },
    orders: {
      query: ListBundleOrders,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Orders") ? { query: { bundleId: route.params.id, limit: latest } } : undefined,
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
      const { promotions } = catalog;
      const own = catalog.bundles;
      const { orders, use } = h.queries;
      const { cycle: cycles, domainExtra } = messages.vocabulary;

      const Used = ({ income, off, sold, span }: BundleUse) => [
        Span(h, words, span, { ...promotions, label: titles.Orders, countOf: ({ orders: count }) => count }),
        Array.isReadonlyArrayNonEmpty(sold) &&
          Part(
            h,
            { title: own.items },
            SoldTable(h, words, texts, { income, sold }, { name: promotions.given, all: off, of: (line) => line.off }),
          ),
      ];

      /** What each part is called, with what the bundle chooses of it and what it leaves to the customer. */
      const partsOf = ({ contents, parts }: BundleView) =>
        Array.map(parts, ({ content, discount }, index) => {
          const named = contents[index] ?? null;
          const off = discount === null ? null : taken(words, catalog, visit.site.currencies, discount);
          if (content._tag === "Domain") {
            const { extras, years, ...some } = content;
            return {
              index,
              name: titles.Domain,
              href: null,
              term: years === null ? own.open : catalog.extensions.years(format.count(years)),
              has: [
                domainsOf(words, catalog, { ...some, years: [] }),
                ...Array.map(extras, (extra) => domainExtra[extra]),
              ],
              off,
            };
          }
          const { cycle, productId, quantity } = content;
          return {
            index,
            name: named === null ? "–" : counted(words, words.translate(named.product.name), quantity),
            href: StaffRoute.Product.href({ params: { id: productId } }),
            term: cycle === null ? own.open : cycles[cycle],
            has:
              named === null
                ? []
                : [
                    ...Array.map(optionTexts(words, named), ({ name, value }) => messages.common.about(name, value)),
                    ...Array.map(named.addons, (addon) =>
                      counted(words, words.translate(addon.product.name), addon.quantity),
                    ),
                  ],
            off,
          };
        });

      const about = ({ description, group, groupId, name, recurring, slug }: BundleView) =>
        Part(
          h,
          { title: titles.Bundle },
          Facts(h, [
            [
              own.link,
              Copyable(h, {
                props: {
                  text: new URL(CustomerRoute.Bundle.href({ params: { bundle: slug } }), visit.site.url).href,
                  label: messages.common.copyLink,
                  look: "text",
                  about: words.translate(name),
                },
              }),
            ],
            [
              catalog.products.group,
              groupId === null || group === null
                ? own.noGroup
                : h.a
                    .attr("href", StaffRoute.ProductGroup.href({ params: { id: groupId } }))
                    .children(words.translate(group)),
            ],
            [promotions.recurring, recurring ? messages.common.yes : messages.common.no],
            [catalog.description, beginningOf(words.translate(description)) || null],
          ]),
        );

      return LoadedPage(h, words, h.queries.bundle, (bundle) => {
        const { id, maxUses, parts, standing, sums, uses } = bundle;
        const name = words.translate(bundle.name);
        const rows = partsOf(bundle);
        const found = Option.getOrNull(AsyncResult.value(use));
        const mayChange = visit.may("catalog.change");
        return Page(h, {
          props: { title: name },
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
                          href: StaffRoute.EditBundle.href({ params: { id } }),
                        },
                        standing === "stopped"
                          ? { name: "resume", label: promotions.resume, icon: "renew" }
                          : standing === "running" || standing === "planned"
                            ? {
                                name: "stop",
                                label: promotions.end,
                                icon: "pause",
                                doubt: { question: own.endQuestion(name), consequence: own.endConsequence },
                              }
                            : false,
                        mayChange && {
                          label: catalog.products.duplicate,
                          icon: "copy",
                          href: StaffRoute.NewBundle.href({ search: { from: id } }),
                        },
                        uses === 0 && {
                          name: "remove",
                          label: messages.common.remove,
                          icon: "delete",
                          isBad: true,
                          doubt: { question: catalog.question(name), consequence: catalog.consequence },
                        },
                      ],
                    },
                  }),
                ],
                figures: Figures(h, [
                  [promotions.period, periodOf(words, catalog, bundle)],
                  [
                    promotions.uses,
                    maxUses === null
                      ? format.number(uses)
                      : promotions.usesOf(format.number(uses), format.number(maxUses)),
                  ],
                  [promotions.income, found && format.money(found.income)],
                  [promotions.given, found && format.money(found.off)],
                ]),
                aside: [about(bundle)],
              },
              Part(
                h,
                { title: own.contents },
                Table(h, words, {
                  rows,
                  key: ({ index }) => `${index}`,
                  empty: { add: null },
                  columns: [
                    {
                      name: catalog.name,
                      cell: (row) =>
                        h.div.children(
                          row.href === null ? row.name : h.a.attr("href", row.href).children(row.name),
                          Array.isReadonlyArrayNonEmpty(row.has) &&
                            h.div.class("faint small").children(Array.join(row.has, " · ")),
                        ),
                    },
                    { name: catalog.products.cycle, cell: ({ term }) => term },
                    ...(sums === null
                      ? [{ name: promotions.discount, cell: (row: (typeof rows)[number]) => row.off ?? "–" }]
                      : []),
                  ],
                }),
              ),
              TriedBundle(h, { props: { terms: { parts, sums }, names: Array.map(rows, (row) => row.name) } }),
              visit.may("reports.promotions") &&
                Loaded(h, words, use, (known) => h.div.class("stack stack-l").children(...Used(known))),
              visit.sees("Orders") && uses > 0 && LatestOrders(h, words, texts, visit, orders, { bundleId: id }),
              visit.sees("Log") && RecordLog(h, { props: { id } }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetBundle.layer,
      GetBundleUse.layer,
      ListBundleOrders.layer,
      StopBundle.layer,
      RemoveBundle.layer,
    ]),
  );
