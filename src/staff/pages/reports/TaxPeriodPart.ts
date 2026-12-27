/** One period of a tax return: what is to be filed and by when, and what was. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import * as More from "#components/More";
import { Figures, Part } from "#components/Record";
import { Day, Status } from "#components/Show";
import { Unfold } from "#components/Unfold";
import { Words } from "#components/Words";
import { CalendarDate } from "#domain/CalendarDate";
import { TaxReturnId } from "#domain/Ids";
import { stateOf, TaxFilingInput, TaxPeriod } from "#domain/TaxReturns";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { moods, sumOf, TaxFigures } from "./TaxFigures.ts";

const to = { ...commands, group: "reports" } as const;

class FileTaxReturn extends UiHttpApi.CommandService<FileTaxReturn>()("staff/FileTaxReturn", {
  ...to,
  endpoint: "fileTaxReturn",
}) {}
class TakeTaxFilingBack extends UiHttpApi.CommandService<TakeTaxFilingBack>()("staff/TakeTaxFilingBack", {
  ...to,
  endpoint: "takeTaxFilingBack",
}) {}

const needs = "billing.change";

/** A return, and the first day of one of its periods. */
const Subject = Schema.Struct({ id: TaxReturnId, from: CalendarDate });

const FilingForm = Form.about("TaxFilingForm", Subject, {
  input: TaxFilingInput,
  command: FileTaxReturn,
  args: (payload, params) => ({ params, payload }),
});
const Menu = More.make("TaxFilingMenu", Subject, {
  takeBack: More.doing({ command: TakeTaxFilingBack, args: (params) => ({ params }), needs }),
});

export const TaxPeriodPart = Html.component({
  name: "TaxPeriodPart",
  props: Schema.Struct({ id: TaxReturnId, period: TaxPeriod }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { id, period } = h.props;
      const { figures, filing, from, until } = period;
      const { returns: own } = texts.reports;
      const { column } = texts.report;
      const { format, today } = words;
      const state = stateOf(period, today);
      const span = format.span(period);
      const isOpen = visit.may(needs) && (state === "due" || state === "overdue" || state === "changed");

      const taxes = visit.may("reports.taxes")
        ? h.a
            .class("small")
            .attr("href", StaffRoute.Report.href({ params: { name: "taxes" }, search: { from, until } }))
            .children(texts.report.report.taxes.title)
        : null;

      return h.section.class("stack stack-l").children(
        Part(
          h,
          {
            title: span,
            more: h.div.class("row").children(
              taxes,
              filing !== null &&
                visit.may(needs) &&
                Menu(h, {
                  props: {
                    subject: { id, from },
                    about: span,
                    entries: [
                      {
                        name: "takeBack",
                        label: own.takeBack,
                        icon: "undo",
                        isBad: true,
                        doubt: { question: own.takeBackQuestion(span), consequence: own.takeBackConsequence },
                      },
                    ],
                  },
                }),
            ),
          },
          Figures(h, [
            [own.state, Status(h, moods[state], own.states[state])],
            [own.due, Day(h, words, period.dueOn)],
            [column.base, sumOf(h.reads, figures, "base")],
            [column.charged, sumOf(h.reads, figures, "charged")],
          ]),
          TaxFigures(h, h.reads, figures),
        ),
        filing !== null &&
          Part(
            h,
            { title: own.states.filed },
            Figures(h, [
              [own.states.filed, format.day(format.dayOf(filing.filedAt))],
              [own.by, filing.by],
              [own.note, filing.note],
              // What was filed is the same as above unless it says so.
              [column.base, period.hasChanged ? sumOf(h.reads, filing.figures, "base") : null],
              [column.charged, period.hasChanged ? sumOf(h.reads, filing.figures, "charged") : null],
            ]),
            period.hasChanged && Unfold(h, own.asFiled, TaxFigures(h, h.reads, filing.figures)),
          ),
        isOpen &&
          FilingForm(h, {
            key: from,
            props: { subject: { id, from }, initial: { note: filing?.note ?? "" } },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                fields.area(fields.cell("note"), { label: own.note, hint: own.noteHint, rows: 2 }),
                fields.submit(filing === null ? own.file : own.again),
              );
            },
          }),
      );
    },
  })
  .pipe(Component.provide([FileTaxReturn.layer, TakeTaxFilingBack.layer]));
