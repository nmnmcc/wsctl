/** Everything that can be known about the business, each report with what it comes to now, and a field that finds one. */
import { Array, Option, pipe, Record, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { SearchInput } from "#components/Control";
import { finding } from "#components/Directory";
import { Front } from "#components/Front";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { Cell, isOwn } from "#domain/Reports";

import { queries } from "../../Client.ts";
import { describedIn } from "../../Reports.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Dispatches, ListDispatches, needs } from "./Dispatches.ts";
import { DispatchForm } from "./DispatchForm.ts";
import { areas, listed, reportsIn } from "./Listed.ts";
import { writtenIn } from "./ReportTable.ts";

class GetReportFigures extends UiHttpApi.QueryService<GetReportFigures>()("staff/GetReportFigures", {
  ...queries,
  group: "reports",
  endpoint: "figures",
}) {}

const Message = UiSchema.TaggedEnum({ Typed: { text: Schema.String }, Sent: {} });

const { Reports: here } = Router.navigable(StaffRoute);

export const Reports = Html.component({
  name: "Reports",
  props: Schema.Struct({ route: StaffRoute.subset(["Reports"]) }),
  model: Schema.Struct({ text: Schema.String }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    figures: { query: GetReportFigures, args: () => ({}) },
    dispatches: { query: ListDispatches, args: () => ({}) },
  },
})
  .make({
    init: () => ({ text: "" }),
    update: {
      Typed: (_, { text }) => ({ text }),
      Sent: ($) => $.run(here.push({}).pipe(Command.asNoop)),
    },
    view: (h, { text }) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { reports: own, titles } = texts;
      const described = describedIn(texts, words);

      const { form } = h.props.route.search;
      const dispatches = Option.getOrElse(AsyncResult.value(h.queries.dispatches), () => []);
      /** What the form in front is about: null if it is something new, and nothing if there is no form. */
      const opened = !visit.may(needs)
        ? undefined
        : form === "new"
          ? null
          : Option.getOrUndefined(Array.findFirst(dispatches, ({ id }) => id === form));

      const figures: Readonly<Record<string, Cell>> = Option.match(AsyncResult.value(h.queries.figures), {
        onNone: () => ({}),
        onSome: (all) => Record.fromIterableWith(all, ({ name, value }) => [name, value]),
      });
      const written = (name: ReturnType<typeof reportsIn>[number]): string => {
        const cell: Cell | undefined = figures[name];
        if (cell === undefined || !isOwn(name)) return "";
        const { unit } = listed[name];
        if (unit === undefined || !Cell.isAnyOf(["Count", "Decimal"])(cell)) return writtenIn(h.reads)(cell);
        return unit === "months" || unit === "hours"
          ? format[unit](cell.value)
          : own.figures[unit](format.count(cell.value));
      };

      const isFound = finding(text);
      const found = pipe(
        areas,
        Array.map((area) => ({
          title: own.areas[area],
          places: pipe(
            reportsIn(area, visit),
            Array.map((name) => ({ name, title: described(name).title })),
            Array.filter(({ title }) => isFound(`${own.areas[area]} ${title}`)),
          ),
        })),
        Array.filter(({ places }) => Array.isReadonlyArrayNonEmpty(places)),
      );
      return Page(h, {
        props: { title: titles.Reports },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                visit.may(needs) &&
                  LinkButton(h, {
                    label: own.sending.open,
                    icon: "schedule",
                    href: StaffRoute.Reports.href({ search: { form: "new" } }),
                  }),
              ],
            }),
            SearchInput(h, { label: own.find, value: text, onUpdate: (next) => Message.Typed({ text: next }) }),
            Array.isReadonlyArrayEmpty(found)
              ? h.p.class("empty").attr("role", "status").children(messages.common.notFound)
              : h.div.class("columns").children(
                  ...Array.map(found, ({ places, title }) =>
                    Part(
                      h,
                      { title },
                      Table(h, words, {
                        rows: places,
                        key: ({ name }) => name,
                        empty: { add: null },
                        columns: [
                          {
                            name: own.table.name,
                            cell: ({ name, title: called }) =>
                              h.a.attr("href", StaffRoute.Report.href({ params: { name } })).children(called),
                          },
                          // Only a plugin knows what its own come to, and how long it takes to find out.
                          ...(Array.some(places, ({ name }) => isOwn(name))
                            ? [
                                {
                                  name: own.table.value,
                                  isNumber: true,
                                  // Some count things with long names, which may take a second line.
                                  cell: ({ name }: (typeof places)[number]) =>
                                    h.span.class("written").children(written(name)),
                                },
                              ]
                            : []),
                        ],
                      }),
                    ).key(title),
                  ),
                ),
            Array.isReadonlyArrayNonEmpty(dispatches) && Dispatches(h, { props: { dispatches } }),
            Front(h, {
              props: {
                name: "form",
                title: opened === undefined ? null : opened === null ? own.sending.open : own.sending.edit,
              },
              slots: {
                form:
                  opened === undefined
                    ? null
                    : DispatchForm(h, {
                        key: form ?? "",
                        props: { known: opened, reports: [], exports: [], back: StaffRoute.Reports.href() },
                        onEmit: { Finished: () => Message.Sent() },
                      }),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([GetReportFigures.layer, ListDispatches.layer]));
