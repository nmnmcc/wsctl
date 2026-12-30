/** The exports that staff have put together, each to be downloaded again with what is there today. */
import { Array, DateTime, Option, Order, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { finding } from "#components/Directory";
import { Filter, FilterChoice, FilterText } from "#components/Filter";
import { Close, Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ExportKind, type ExportView, kindsFor } from "#domain/Exports";
import type { ExportId } from "#domain/Ids";
import { addressIn } from "#domain/Site";

import { addresses, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DeliveryServerForm } from "./DeliveryServerForm.ts";
import { ListDispatches, scheduleOf } from "./Dispatches.ts";
import { filterText, ListExports } from "./ExportForm.ts";

class CountExports extends UiHttpApi.QueryService<CountExports>()("staff/CountExports", {
  ...queries,
  group: "reports",
  endpoint: "exportFigures",
}) {}

const Message = UiSchema.TaggedEnum({ Finished: {} });

export const Exports = Html.component({
  name: "Exports",
  props: Schema.Struct({ route: StaffRoute.subset(["Exports"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    exports: { query: ListExports, args: () => ({}) },
    figures: { query: CountExports, args: () => ({}) },
    dispatches: { query: ListDispatches, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.run(Close.make({ name: "do" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { takenList } = words.messages.vocabulary;
      const { titles } = texts;
      const own = texts.reports.exports;
      const { sending } = texts.reports;
      const { do: doing, kind: shown, search, sent: isSent } = h.props.route.search;
      const isNamed = finding(search ?? "");
      const sentWith = (id: ExportId) =>
        Array.filter(dispatches, ({ exports: all }) => Array.some(all, (one) => one.id === id));
      const found = (all: ReadonlyArray<ExportView>) =>
        Array.filter(
          all,
          ({ id, kind, name }) =>
            isNamed(name) &&
            (shown === undefined || shown === kind) &&
            (isSent === undefined || (isSent === "regularly") === Array.isReadonlyArrayNonEmpty(sentWith(id))),
        );
      /** When its file was taken last, by somebody or because it goes out by itself. */
      const lastTaken = ({ downloaded, id }: ExportView) =>
        pipe(
          [
            ...(downloaded === null ? [] : [{ at: downloaded.at, by: downloaded.by }]),
            ...Array.flatMap(sentWith(id), ({ sentAt }) =>
              sentAt === null ? [] : [{ at: sentAt, by: sending.title }],
            ),
          ],
          Array.sortWith(({ at }) => at, Order.flip(DateTime.Order)),
          Array.head,
        );
      const dispatches = Option.getOrElse(AsyncResult.value(h.queries.dispatches), () => []);
      const countOf = (id: ExportId) =>
        pipe(
          AsyncResult.value(h.queries.figures),
          Option.flatMap(Array.findFirst((figure) => figure.id === id)),
          Option.match({ onNone: () => "", onSome: ({ count }) => words.format.number(count) }),
        );
      const add = { label: titles.NewExport, href: StaffRoute.NewExport.href() };
      const maySetUp = visit.may("all");
      // Who may change none of the kinds of records makes no export.
      const mayAdd = Array.isReadonlyArrayNonEmpty(kindsFor(visit.may));
      return Page(h, {
        props: { title: titles.Exports },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                mayAdd && Opening(h, { props: { ...add, look: "main", icon: "add" } }),
                maySetUp &&
                  LinkButton(h, {
                    label: sending.server.title,
                    icon: "server",
                    href: StaffRoute.Exports.href({ search: { do: "server" } }),
                  }),
              ],
            }),
            Filter(
              h,
              FilterText({ label: texts.setup.name, name: "search", value: search }),
              FilterChoice({
                label: own.kind,
                name: "kind",
                value: shown,
                options: Array.map(ExportKind.literals, (value) => ({ value, label: takenList[value] })),
              }),
              FilterChoice({
                label: sending.title,
                name: "sent",
                value: isSent,
                options: [
                  { value: "regularly", label: own.sent.regularly },
                  { value: "never", label: own.sent.never },
                ],
              }),
            ),
            Loaded(h, words, h.queries.exports, (exports) =>
              Table(h, words, {
                rows: found(exports),
                key: ({ id }) => id,
                empty: Array.isReadonlyArrayEmpty(exports)
                  ? { text: own.empty, add: mayAdd ? add : null }
                  : { text: words.messages.common.notFound, add: null },
                columns: [
                  {
                    name: texts.setup.name,
                    cell: ({ id, name }) => h.a.attr("href", StaffRoute.Export.href({ params: { id } })).children(name),
                  },
                  { name: own.kind, isShort: true, cell: ({ kind }) => takenList[kind] },
                  {
                    name: own.filters,
                    cell: ({ filters, kind }) =>
                      Array.isReadonlyArrayNonEmpty(filters) &&
                      h.ul
                        .class("stack stack-s")
                        .children(
                          ...Array.map(filters, (filter, index) =>
                            h.li.key(`${index}`).children(filterText(h.reads, kind, filter)),
                          ),
                        ),
                  },
                  { name: own.rows, isNumber: true, cell: ({ id }) => countOf(id) },
                  {
                    name: own.lastDownload,
                    cell: (one) =>
                      Option.match(lastTaken(one), {
                        onNone: () => null,
                        onSome: ({ at, by }) =>
                          h.div.children(Recent(h, words, at), by !== null && h.div.class("faint small").children(by)),
                      }),
                  },
                  {
                    name: sending.title,
                    cell: ({ id }) => {
                      const sent = sentWith(id);
                      return (
                        Array.isReadonlyArrayNonEmpty(sent) &&
                        h.ul
                          .class("stack stack-s")
                          .children(
                            ...Array.map(sent, (dispatch) =>
                              h.li
                                .key(dispatch.id)
                                .children(
                                  scheduleOf(h.reads, dispatch),
                                  !dispatch.enabled && h.div.class("faint small").children(sending.paused),
                                ),
                            ),
                          )
                      );
                    },
                  },
                  {
                    name: null,
                    cell: ({ id, name }) =>
                      LinkButton(h, {
                        label: own.download,
                        icon: "download",
                        look: "text",
                        href: addressIn(visit.site, addresses.reports.exportFile({ params: { id } })),
                      })
                        .attrs({ rel: "external", download: "" })
                        .attr("aria-label", words.messages.common.about(own.download, name)),
                  },
                ],
              }),
            ),
            Front(h, {
              props: { name: "do", title: maySetUp && doing === "server" ? sending.server.title : null },
              slots: {
                form:
                  maySetUp && doing === "server"
                    ? DeliveryServerForm(h, {
                        props: { back: StaffRoute.Exports.href() },
                        onEmit: { Finished: () => Message.Finished() },
                      })
                    : null,
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListExports.layer, CountExports.layer, ListDispatches.layer, Close.layer]));
