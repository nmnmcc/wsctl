/** One report: what its figures add up to, a picture where it says more, all of them as a table and as a file, and what belongs to it. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton, LinkButton } from "#components/Button";
import { Filter, FilterChoice } from "#components/Filter";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { SpanViews } from "#components/SpanViews";
import { type Wording, Words } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import { canBeOf, type ReportFilter, type ReportScope, scopeIn } from "#domain/Reports";
import { before, type Span, spanOf } from "#domain/Spans";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { labelOf } from "#localization/Reports";

import { Change } from "../../Change.ts";
import { addresses, queries } from "../../Client.ts";
import { describedIn } from "../../Reports.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { needs } from "./Dispatches.ts";
import { DispatchForm } from "./DispatchForm.ts";
import {
  asCell,
  courseOf,
  type Figure,
  isSaidBefore,
  isTelling,
  type Look,
  lookOf,
  monthFrom,
  picturesOf,
  type Row,
  sumsOf,
} from "./Figures.ts";
import { GetReport, ReportPart } from "./ReportPart.ts";
import { Drawing, ReportTable, writtenIn } from "./ReportTable.ts";
import { ReturnsPart } from "./ReturnsPart.ts";

class GetChoices extends UiHttpApi.QueryService<GetChoices>()("staff/GetReportChoices", {
  ...queries,
  group: "reports",
  endpoint: "choices",
}) {}
class GetHeadlines extends UiHttpApi.QueryService<GetHeadlines>()("staff/GetHeadlines", {
  ...queries,
  group: "reports",
  endpoint: "headlines",
}) {}

/** The days that the page is about. A report about the present has none. */
const daysOf = (
  { search }: Extract<StaffRoute, { readonly _tag: "Report" }>,
  { span }: Look,
  today: CalendarDate,
): Span | null => (span === null ? null : spanOf(search, today, span));

/** The report of the page. */
const lookAt = (
  { params: { name } }: Extract<StaffRoute, { readonly _tag: "Report" }>,
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
): Look => lookOf(name, describedIn(texts, words)(name));

/** What the page asks for, as its address says it. */
const filterOf = ({ search }: Extract<StaffRoute, { readonly _tag: "Report" }>): ReportFilter =>
  Struct.omit(search, ["do"]);

/** Whether the page is about a part of the business. */
const isPart = (scope: ReportScope): boolean => Array.isReadonlyArrayNonEmpty(Struct.keys(scope));

const Message = UiSchema.TaggedEnum({ Sent: {} });

/** Where all stands that goes out regularly. */
const { Reports: list } = Router.navigable(StaffRoute);

export const Report = Html.component({
  name: "Report",
  props: Schema.Struct({ route: StaffRoute.subset(["Report"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    report: {
      query: GetReport,
      args: ({ props: { route } }) => ({ params: route.params, query: filterOf(route) }),
    },
    choices: { query: GetChoices, args: ({ props: { route } }) => ({ params: route.params }) },
    /** The same about the time before, to compare its sums with. */
    earlier: {
      query: GetReport,
      args: ({ props: { route }, reads }) => {
        const look = lookAt(route, reads);
        const span = daysOf(route, look, reads.words.today);
        return span !== null && Array.isReadonlyArrayNonEmpty(look.totals)
          ? { params: route.params, query: { ...scopeIn(filterOf(route)), ...before(span) } }
          : undefined;
      },
    },
    /** They are about all of the business. */
    headlines: {
      query: GetHeadlines,
      args: ({ props: { route } }) => {
        const filter = filterOf(route);
        return isPart(scopeIn(filter)) ? undefined : { params: route.params, query: filter };
      },
    },
    /** The months around, if the page is about too few of them to draw. */
    course: {
      query: GetReport,
      args: ({ props: { route }, reads }) => {
        const { today } = reads.words;
        const look = lookAt(route, reads);
        const span = daysOf(route, look, today);
        const query = span === null ? undefined : courseOf(look, span, today);
        return query === undefined
          ? undefined
          : { params: route.params, query: { ...scopeIn(filterOf(route)), ...query } };
      },
    },
  },
})
  .make({
    init: () => null,
    update: { Sent: ($) => $.run(list.push({}).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, today } = words;
      const { reports: own } = texts;
      const { route } = h.props;
      const { params } = route;
      const { do: doing } = route.search;
      const search = filterOf(route);
      const scope = scopeIn(search);
      const { name } = params;
      // What goes out by itself is always about all.
      const maySend = visit.may(needs) && !isPart(scope);
      const isSending = maySend && doing === "send";
      const look = lookAt(route, h.reads);
      const { about, more, title, totals: summed } = look;
      const span = daysOf(route, look, today);
      const written = writtenIn(h.reads);

      /** A part of the figures would make wrong sums, and a wrong picture. */
      const earlier = Option.filter(AsyncResult.value(h.queries.earlier), ({ isComplete }) => isComplete);

      // What is too long to show is too long to print.
      const isPrintable = Option.exists(AsyncResult.value(h.queries.report), ({ isComplete }) => isComplete);

      const change = (column: string, { currency, value }: Figure) =>
        Option.match(earlier, {
          onNone: () => null,
          onSome: ({ rows }) => {
            const was = Option.match(
              Array.findFirst(sumsOf(look, rows, column), (sum) => sum.currency?.code === currency?.code),
              { onNone: () => 0, onSome: (sum) => sum.value },
            );
            return Change(h, words, texts, { now: value, before: was });
          },
        });

      const sums = (rows: ReadonlyArray<Row>) =>
        h.ul.class("tiles").children(
          ...Array.map(summed, (column) =>
            h.li
              .key(column)
              .class("tile")
              .children(
                h.span.class("faint").children(labelOf(look, column)),
                ...Array.map(sumsOf(look, rows, column), (sum) =>
                  h.div
                    .key(sum.currency?.code ?? "")
                    .children(h.div.class("figure").children(written(asCell(sum))), change(column, sum)),
                ),
              ),
          ),
        );

      const headlines = Option.getOrElse(AsyncResult.value(h.queries.headlines), () => []);
      const tiles = () =>
        h.ul.class("tiles").children(
          ...Array.map(headlines, ({ beside, name: figure, value }) =>
            h.li
              .key(figure)
              .class("tile")
              .children(
                h.span.class("faint").children(own.headlines[figure].label),
                h.div
                  .class("figure")
                  .children(
                    figure === "first_reply" && value._tag === "Decimal"
                      ? format.hours(value.value)
                      : figure === "longest_overdue" && value._tag === "Count"
                        ? format.days(value.value)
                        : written(value),
                  ),
                beside !== null && h.span.class("faint").children(own.headlines[figure].beside(written(beside))),
              ),
          ),
        );

      const drawn = (rows: ReadonlyArray<Row>) => {
        const pictures = Array.filter(picturesOf(look, rows), isTelling);
        if (pictures.length === 0) return null;
        return h.div.class(pictures.length > 1 ? "columns columns-l" : "stack").children(
          ...Array.map(pictures, (picture) =>
            Drawing(h, h.reads, look, picture, {
              hot: span?.until ?? today,
              leadsTo: (month) => StaffRoute.Report.href({ params, search: { ...scope, ...monthFrom(month, today) } }),
            }).key(picture.currency?.code ?? ""),
          ),
        );
      };

      /** By what the report can be narrowed, if there is anything to choose. */
      const narrowing = Option.match(AsyncResult.value(h.queries.choices), {
        onNone: () => [],
        onSome: ({ country = [], group = [], product = [], server = [] }) =>
          Array.filter(
            [
              FilterChoice({
                label: texts.customers.fields.group,
                name: "group",
                value: scope.group,
                options: Array.map(group, ({ id, name: label }) => ({ value: id, label })),
              }),
              FilterChoice({
                label: messages.common.country,
                name: "country",
                value: scope.country,
                options: Array.sortWith(
                  Array.map(country, (value) => ({ value, label: format.country(value) })),
                  Struct.get("label"),
                  format.order,
                ),
              }),
              FilterChoice({
                label: texts.titles.Product,
                name: "product",
                value: scope.product,
                options: Array.map(product, ({ id, name: called }) => ({ value: id, label: words.translate(called) })),
              }),
              FilterChoice({
                label: texts.titles.Server,
                name: "server",
                value: scope.server,
                options: Array.map(server, ({ id, name: label }) => ({ value: id, label })),
              }),
            ],
            (part) => part._tag === "Choice" && Array.isReadonlyArrayNonEmpty(part.options),
          ),
      });

      const isDrawnAround = span !== null && courseOf(look, span, today) !== undefined;
      const around = Option.filter(AsyncResult.value(h.queries.course), ({ isComplete }) => isComplete);

      return Page(h, {
        props: { title },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              about,
              actions: [
                DownloadButton(h, visit.site, {
                  label: own.download,
                  path: addresses.reports.file({ params, query: search }),
                }),
                isPrintable &&
                  DownloadButton(h, visit.site, {
                    label: own.print,
                    path: addresses.reports.print({ params, query: search }),
                  }),
                maySend &&
                  LinkButton(h, {
                    label: own.sending.open,
                    icon: "schedule",
                    href: StaffRoute.Report.href({ params, search: { ...search, do: "send" } }),
                  }),
              ],
            }),
            h.div.class("stack stack-s").children(
              span !== null &&
                SpanViews(h, {
                  props: {
                    span,
                    today,
                    from: search.from,
                    until: search.until,
                    preset: look.span ?? undefined,
                  },
                }),
              h.p
                .class("faint")
                .children(
                  span === null ? own.present(format.day(today)) : format.span(span),
                  span !== null &&
                    Array.isReadonlyArrayEmpty(headlines) &&
                    Option.isSome(earlier) && [" ", own.change.against(format.span(before(span)))],
                ),
            ),
            Array.isReadonlyArrayNonEmpty(narrowing) && Filter(h, ...narrowing),
            Loaded(h, words, h.queries.report, ({ isComplete, rows }) =>
              h.div.class("stack stack-l").children(
                Array.isReadonlyArrayNonEmpty(headlines)
                  ? tiles()
                  : isComplete && Array.isReadonlyArrayNonEmpty(summed) && rows.length > 0 && sums(rows),
                isDrawnAround
                  ? Option.match(around, {
                      onNone: () => null,
                      onSome: (course) => drawn(course.rows),
                    })
                  : isComplete && drawn(rows),
                !(isComplete && isSaidBefore(look, rows)) && ReportTable(h, h.reads, look, { isComplete, rows }),
              ),
            ),
            name === "taxes" &&
              !isPart(scope) &&
              span !== null &&
              visit.may("billing") &&
              ReturnsPart(h, { props: { span: { from: span.from, until: span.until } } }),
            ...Array.map(
              Array.filter(
                Array.map(more, (beside) =>
                  Array.filter(beside, (part) => visit.may(`reports.${part.name}`) && canBeOf(part.name, scope)),
                ),
                Array.isReadonlyArrayNonEmpty,
              ),
              (beside, index) =>
                h.div
                  .key(`${index}`)
                  .class(beside.length > 1 ? "columns columns-l" : "stack")
                  .children(
                    ...Array.map(beside, (part) =>
                      ReportPart(h, { key: part.name, props: { ...part, of: name, scope, span } }),
                    ),
                  ),
            ),
            Front(h, {
              props: { name: "do", title: isSending ? own.sending.open : null },
              slots: {
                form: isSending
                  ? DispatchForm(h, {
                      props: {
                        known: null,
                        reports: [name],
                        exports: [],
                        back: StaffRoute.Report.href({ params, search }),
                      },
                      onEmit: { Finished: () => Message.Sent() },
                    })
                  : null,
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([GetReport.layer, GetChoices.layer, GetHeadlines.layer]));
