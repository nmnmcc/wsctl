/** The tax returns of the operator: what is due when, the figures of each period, and which were filed. */
import { Array, Option, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Front } from "#components/Front";
import { Lines } from "#components/Lines";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Panes } from "#components/Panes";
import { Head, Part } from "#components/Record";
import { Day, Empty, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import { TaxReturnId } from "#domain/Ids";
import { stateOf, type TaxPeriod, type TaxReturnView, type TaxScope } from "#domain/TaxReturns";
import { countries as named } from "#localization/Names";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListTaxReturns, moods, sumOf } from "./TaxFigures.ts";
import { TaxPeriodPart } from "./TaxPeriodPart.ts";
import { TaxReturnForm } from "./TaxReturnForm.ts";

class RemoveTaxReturn extends UiHttpApi.CommandService<RemoveTaxReturn>()("staff/RemoveTaxReturn", {
  ...commands,
  group: "reports",
  endpoint: "removeTaxReturn",
}) {}

const needs = "billing.change";

const Menu = More.make("TaxReturnMenu", TaxReturnId, {
  remove: More.doing({ command: RemoveTaxReturn, args: (id) => ({ params: { id } }), needs }),
});

/** The period that is next to be filed: the oldest that is over and not filed, or else the latest. */
const nextOf = ({ periods }: TaxReturnView, today: CalendarDate): Option.Option<TaxPeriod> =>
  Option.orElse(
    Array.findLast(periods, (one) => Array.contains(["due", "overdue"], stateOf(one, today))),
    () => Array.head(periods),
  );

const Message = UiSchema.TaggedEnum({ Finished: {} });

const { TaxReturns: address } = Router.navigable(StaffRoute);

export const TaxReturns = Html.component({
  name: "TaxReturns",
  props: Schema.Struct({ route: StaffRoute.subset(["TaxReturns"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { returns: { query: ListTaxReturns, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: {
      Finished: ($) => {
        const { open } = $.props.route.search;
        return $.run(address.push({ search: open === undefined ? {} : { open } }).pipe(Command.asNoop));
      },
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, today } = words;
      const { returns: own } = texts.reports;
      const { column } = texts.report;
      const title = texts.titles.TaxReturns;
      const { form, from, open } = h.props.route.search;
      const mayChange = visit.may(needs);

      const placesOf = (scope: TaxScope): string => {
        if (scope._tag === "ReverseCharge") return own.scopes.ReverseCharge;
        if (Array.isReadonlyArrayEmpty(scope.countries)) return own.everywhere;
        const places = format.list(Array.map(named(format, scope.countries), ({ label }) => label));
        return scope._tag === "Within" ? places : own.outside(places);
      };

      const periods = (one: TaxReturnView) =>
        Part(
          h,
          { title: own.periods },
          Table(h, words, {
            rows: one.periods,
            key: (period) => period.from,
            empty: { add: null },
            columns: [
              {
                name: own.period,
                cell: (period) =>
                  h.a
                    .attr("href", StaffRoute.TaxReturns.href({ search: { open: one.id, from: period.from } }))
                    .children(format.span(period)),
              },
              { name: own.due, isShort: true, cell: ({ dueOn }) => Day(h, words, dueOn) },
              {
                name: own.state,
                isShort: true,
                cell: (period) => {
                  const state = stateOf(period, today);
                  return Status(h, moods[state], own.states[state]);
                },
              },
              { name: column.base, isNumber: true, cell: ({ figures }) => sumOf(h.reads, figures, "base") },
              { name: column.charged, isNumber: true, cell: ({ figures }) => sumOf(h.reads, figures, "charged") },
            ],
          }),
        );

      const entry = (one: TaxReturnView) => {
        const period = Option.orElse(
          Array.findFirst(one.periods, (each) => each.from === from),
          () => nextOf(one, today),
        );
        const isFiled = Array.some(one.periods, ({ filing }) => filing !== null);
        return h.section.class("stack stack-l").children(
          h.div.class("row-apart").children(
            h.div(h.h2(one.name), h.p.class("faint").children(own.lengths[one.every], " · ", placesOf(one.scope))),
            mayChange &&
              Menu(h, {
                key: one.id,
                props: {
                  subject: one.id,
                  about: one.name,
                  entries: [
                    {
                      label: messages.common.edit,
                      icon: "edit",
                      href: StaffRoute.TaxReturns.href({ search: { open: one.id, form: one.id } }),
                    },
                    !isFiled && {
                      name: "remove",
                      label: messages.common.remove,
                      icon: "delete",
                      isBad: true,
                      doubt: { question: own.removeQuestion(one.name), consequence: own.removeConsequence },
                    },
                  ],
                },
              }),
          ),
          Option.match(period, {
            onNone: () => null,
            onSome: (shown) =>
              TaxPeriodPart(h, { key: `${one.id} ${shown.from}`, props: { id: one.id, period: shown } }),
          }),
          one.periods.length > 1 && periods(one),
        );
      };

      return LoadedPage(h, words, h.queries.returns, ({ countries, returns }) => {
        const shown = Option.orElse(
          Array.findFirst(returns, ({ id }) => id === open),
          () => Array.head(returns),
        );
        const back = StaffRoute.TaxReturns.href({ search: open === undefined ? {} : { open } });
        /** What the form in front is about: null if it is something new, and nothing if there is no form. */
        const opened = !mayChange
          ? undefined
          : form === "new"
            ? null
            : Option.getOrUndefined(Array.findFirst(returns, ({ id }) => id === form));
        const add = { label: own.add, href: StaffRoute.TaxReturns.href({ search: { form: "new" } }) };
        return Page(h, {
          props: { title },
          view: (page) =>
            h.section.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1),
                actions: [mayChange && returns.length > 0 && LinkButton(h, { ...add, icon: "add" })],
              }),
              Option.match(shown, {
                onNone: () => Empty(h, { text: own.empty, add: mayChange ? add : null }),
                onSome: (one) =>
                  Panes(h, {
                    open: one.id,
                    called: one.name,
                    isSlim: true,
                    isOffered: open === undefined,
                    back: { label: title, href: StaffRoute.TaxReturns.href() },
                    list: () =>
                      Lines(
                        h,
                        title,
                        Array.map(returns, (each) => ({
                          key: each.id,
                          name: each.name,
                          href: StaffRoute.TaxReturns.href({ search: { open: each.id } }),
                          isCurrent: each.id === one.id,
                          ...Option.match(nextOf(each, today), {
                            onNone: () => ({ about: own.lengths[each.every], end: null }),
                            onSome: (period) => {
                              const state = stateOf(period, today);
                              return {
                                about: `${format.span(period)} · ${own.dueBy(format.day(period.dueOn))}`,
                                end: Status(h, moods[state], own.states[state]),
                              };
                            },
                          }),
                        })),
                      ),
                    entry: entry(one),
                  }),
              }),
              Front(h, {
                props: {
                  name: "form",
                  title: opened === undefined ? null : (opened?.name ?? own.add),
                },
                slots: {
                  form:
                    opened === undefined
                      ? null
                      : TaxReturnForm(h, {
                          key: opened?.id ?? "new",
                          props: { known: opened, countries, back },
                          onEmit: { Finished: () => Message.Finished() },
                        }),
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([ListTaxReturns.layer, RemoveTaxReturn.layer]));
