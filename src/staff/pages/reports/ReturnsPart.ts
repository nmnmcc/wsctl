/** The periods of tax returns that some days belong to, beside the report on taxes. */
import { Array, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Part, PartLink } from "#components/Record";
import { Day, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { Span } from "#domain/Spans";
import { stateOf, type TaxPeriod, type TaxReturnView } from "#domain/TaxReturns";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { ListTaxReturns, moods, sumOf } from "./TaxFigures.ts";

interface Row extends Pick<TaxReturnView, "id" | "name"> {
  readonly period: TaxPeriod;
}

export const ReturnsPart = Html.component({
  name: "ReturnsPart",
  props: Schema.Struct({ span: Span }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { returns: { query: ListTaxReturns, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { from, until } = h.props.span;
      const { returns: own } = texts.reports;
      const { column } = texts.report;
      const { format, messages, today } = words;
      const table = (returns: ReadonlyArray<TaxReturnView>) => {
        const rows = Array.flatMap(returns, ({ id, name, periods }) =>
          Array.map(
            Array.filter(periods, (period) => from <= period.until && period.from <= until),
            (period): Row => ({ id, name, period }),
          ),
        );
        return Table(h, words, {
          rows,
          key: ({ id, period }) => `${id} ${period.from}`,
          empty: { text: own.empty, add: null },
          columns: [
            {
              name: own.name,
              cell: ({ id, name, period }) =>
                h.div(
                  h.a
                    .attr("href", StaffRoute.TaxReturns.href({ search: { open: id, from: period.from } }))
                    .children(name),
                  h.div.class("faint small").children(format.span(period)),
                ),
            },
            { name: column.base, isNumber: true, cell: ({ period }) => sumOf(h.reads, period.figures, "base") },
            { name: column.charged, isNumber: true, cell: ({ period }) => sumOf(h.reads, period.figures, "charged") },
            { name: own.due, isShort: true, cell: ({ period }) => Day(h, words, period.dueOn) },
            {
              name: own.state,
              isShort: true,
              cell: ({ period }) => {
                const state = stateOf(period, today);
                return Status(h, moods[state], own.states[state]);
              },
            },
          ],
        });
      };
      return Part(
        h,
        {
          title: texts.titles.TaxReturns,
          more: PartLink(h, words, {
            href: StaffRoute.TaxReturns.href(),
            label: messages.common.seeAll,
            of: texts.titles.TaxReturns,
          }).class("small"),
        },
        Loaded(h, words, h.queries.returns, ({ returns }) => table(returns)),
      );
    },
  })
  .pipe(Component.provide(ListTaxReturns.layer));
