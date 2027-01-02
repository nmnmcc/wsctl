/** Another report about the same matter: its first rows, or what is drawn of it, and the way to all of it. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Part, PartLink } from "#components/Record";
import { Words } from "#components/Words";
import { AnyReport, ReportName, ReportScope } from "#domain/Reports";
import { Span } from "#domain/Spans";

import { queries } from "../../Client.ts";
import { describedIn } from "../../Reports.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { courseOf, hasBars, isTelling, lookOf, monthFrom, picturesOf } from "./Figures.ts";
import { Drawing, ReportTable } from "./ReportTable.ts";

export class GetReport extends UiHttpApi.QueryService<GetReport>()("staff/GetReport", {
  ...queries,
  group: "reports",
  endpoint: "get",
}) {}

/** More rows than this have a page of their own. */
const mostShown = 10;

export const ReportPart = Html.component({
  name: "ReportPart",
  props: Schema.Struct({
    name: ReportName,
    look: Schema.Literals(["picture", "table"]),
    /** The report of the page, to which a month that is drawn leads. */
    of: AnyReport,
    /** The days that the page is about. A page about the present has none. */
    span: Schema.NullOr(Span),
    /** The part of the business that the page is about. */
    scope: ReportScope,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    report: {
      query: GetReport,
      args: ({ props: { look, name, scope, span }, reads: { texts, words } }) => {
        const report = lookOf(name, describedIn(texts, words)(name));
        return {
          params: { name },
          query: {
            ...scope,
            ...(span !== null &&
              report.span !== null &&
              ((look === "picture" ? courseOf(report, span, words.today) : undefined) ?? span)),
          },
        };
      },
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { reports: own } = texts;
      const { look, name, of, scope, span } = h.props;
      const report = lookOf(name, describedIn(texts, words)(name));
      const search = { ...scope, ...(report.span !== null && span) };
      const { format, messages, today } = words;
      return Part(
        h,
        {
          title: report.title,
          more: Option.match(AsyncResult.value(h.queries.report), {
            onNone: () => null,
            onSome: ({ isComplete, rows }) =>
              rows.length > 0 &&
              PartLink(h, words, {
                href: StaffRoute.Report.href({ params: { name }, search }),
                label:
                  look === "table"
                    ? own.all(`${format.number(rows.length)}${isComplete ? "" : "+"}`)
                    : messages.common.all,
                of: report.title,
              }).class("small"),
          }),
        },
        // A page about the present says of which days a part is that is about some. In a picture each month has its name.
        look === "table" &&
          span === null &&
          Option.match(Option.flatMapNullishOr(AsyncResult.value(h.queries.report), Struct.get("period")), {
            onNone: () => null,
            onSome: (period) => h.p.class("faint").children(format.span(period)),
          }),
        Loaded(h, words, h.queries.report, ({ isComplete, rows }) => {
          if (rows.length === 0) return h.p.class("faint").children(own.empty);
          const pictures = look === "picture" && isComplete ? Array.filter(picturesOf(report, rows), hasBars) : [];
          // A single month is a number, and no picture.
          return Array.some(pictures, isTelling)
            ? h.div.class("stack").children(
                ...Array.map(pictures, (picture) =>
                  Drawing(h, h.reads, report, picture, {
                    hot: span?.until ?? today,
                    leadsTo: (month) =>
                      StaffRoute.Report.href({
                        params: { name: of },
                        search: { ...scope, ...monthFrom(month, today) },
                      }),
                  }).key(picture.currency?.code ?? ""),
                ),
              )
            : ReportTable(h, h.reads, report, { isComplete: true, rows: Array.take(rows, mostShown) });
        }),
      );
    },
  })
  .pipe(Component.provide(GetReport.layer));
