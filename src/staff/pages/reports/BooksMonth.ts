/** A month of the books: what came in and went out, its entries, and its files, with those that the accountant has. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Figures, Part } from "#components/Record";
import { Day, Empty, Notice, Stated } from "#components/Show";
import { Rows, Table } from "#components/Table";
import { Unfold } from "#components/Unfold";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import {
  type Batch,
  type BooksEntry,
  BooksEntryFilter,
  type BooksMonthView,
  type BooksPart,
  stateOf,
} from "#domain/Books";
import { Month } from "#domain/CalendarDate";
import { BooksHandoverId } from "#domain/Ids";
import { addressIn } from "#domain/Site";
import { spanOfMonth } from "#domain/Spans";

import { addresses, commands, queries } from "../../Client.ts";
import { pageOf } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetBooks, ListExports } from "./BooksFiles.ts";

const from = { ...queries, group: "reports" } as const;
const to = { ...commands, group: "reports" } as const;

class GetMonth extends UiHttpApi.QueryService<GetMonth>()("staff/GetBooksMonth", { ...from, endpoint: "booksMonth" }) {}
class ListEntries extends UiHttpApi.QueryService<ListEntries>()("staff/ListBooksEntries", {
  ...from,
  endpoint: "booksEntries",
}) {}
class HandOver extends UiHttpApi.CommandService<HandOver>()("staff/HandOverBooks", {
  ...to,
  endpoint: "handOverBooks",
}) {}
class TakeBack extends UiHttpApi.CommandService<TakeBack>()("staff/TakeBooksBack", {
  ...to,
  endpoint: "takeBooksBack",
}) {}

const needs = "billing.change";

const HandOverButton = Action.make("HandOverBooks", Month, {
  command: HandOver,
  args: (month) => ({ params: { month } }),
  needs,
});
const HandoverMenu = More.make("BooksHandoverMenu", BooksHandoverId, {
  takeBack: More.doing({ command: TakeBack, args: (id) => ({ params: { id } }) }),
});

/** One posting, what an entry sells that has no account yet, or an entry that has neither. */
interface Line {
  readonly key: string;
  readonly entry: BooksEntry;
  readonly posting: BooksEntry["postings"][number] | null;
  readonly unplaced: BooksEntry["unplaced"][number] | null;
}
const linesOf = (entry: BooksEntry): ReadonlyArray<Line> => {
  const lines = [
    ...Array.map(entry.postings, (posting) => ({ entry, posting, unplaced: null })),
    ...Array.map(entry.unplaced, (unplaced) => ({ entry, posting: null, unplaced })),
  ];
  return Array.isReadonlyArrayNonEmpty(lines)
    ? Array.map(lines, (line, index) => ({ key: `${entry.id}-${index}`, ...line }))
    : [{ key: entry.id, entry, posting: null, unplaced: null }];
};

/** The entries that a file has, and since when somebody has it. */
interface File {
  readonly key: string;
  readonly part: BooksPart | undefined;
  readonly entries: number;
  readonly handover: BooksMonthView["handovers"][number] | null;
}

export const BooksMonth = Html.component({
  name: "BooksMonth",
  props: Schema.Struct({ month: Month, ...BooksEntryFilter.fields }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    month: { query: GetMonth, args: ({ props: { month } }) => ({ params: { month } }) },
    entries: {
      query: ListEntries,
      args: ({ props: { month, ...filter } }) => ({ params: { month }, query: filter }),
    },
    /** What there is to know of the file for DATEV. */
    books: { query: GetBooks, args: ({ props: { month } }) => ({ query: spanOfMonth(month) }) },
    exports: { query: ListExports, args: ({ props: { month } }) => ({ query: spanOfMonth(month) }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { books: own } = texts.reports;
      const { column } = texts.report;
      const { before, month, only } = h.props;
      const span = spanOfMonth(month);
      const datev = Option.getOrNull(AsyncResult.value(h.queries.books));
      const exports = Option.getOrElse(AsyncResult.value(h.queries.exports), Array.empty);

      const unplaced = ({ country, rate }: Pick<BooksMonthView["unplaced"][number], "country" | "rate">) =>
        country === null
          ? own.unplaced.at(format.rate(rate))
          : own.unplaced.from(format.country(country), format.rate(rate));

      /** What keeps some entries out of the files, with a way to change that. */
      const missing = (view: BooksMonthView) =>
        Array.isReadonlyArrayNonEmpty(view.unplaced) &&
        Notice(
          h,
          "info",
          h.div(
            ...Array.map(view.unplaced, ({ country, entries, rate }) =>
              h.div
                .key(`${rate} ${country}`)
                .class("row-apart")
                .children(
                  h.div(
                    h.div(unplaced({ country, rate })),
                    h.div.class("faint small").children(own.count(format.count(entries))),
                  ),
                  Opening(h, {
                    key: `${rate} ${country}`,
                    props: {
                      label: own.setAccount,
                      needs: "settings.change",
                      href: StaffRoute.Books.href({
                        search: { month, do: "account", rate, ...(country === null ? {} : { country }) },
                      }),
                    },
                  }),
                ),
            ),
          ),
        );

      const entries = (view: BooksMonthView) =>
        Part(
          h,
          { title: own.entries },
          view.open > 0 &&
            view.open < view.entries &&
            Views(
              h,
              own.entries,
              Array.map([undefined, "open"] as const, (one) => ({
                label: one === undefined ? own.all : own.states.open,
                count: format.number(one === undefined ? view.entries : view.open),
                isCurrent: only === one,
                href: StaffRoute.Books.href({ search: { month, ...(one === undefined ? {} : { only: one }) } }),
              })),
            ),
          Loaded(h, words, h.queries.entries, (found) => {
            const lines: ReadonlyArray<Line> = Array.flatMap(found.entries, linesOf);
            return h.div.class("stack").children(
              Table(h, words, {
                rows: lines,
                key: ({ key }) => key,
                empty: { text: own.empty, add: null },
                columns: [
                  { name: column.day, isShort: true, cell: ({ entry }) => Day(h, words, entry.day) },
                  {
                    name: column.document,
                    cell: ({ entry: { about, document } }) => {
                      if (about === null) return document;
                      const page = pageOf(about);
                      return visit.sees(page.tag)
                        ? h.a.attr("href", page.href).children(document === "" ? own.entries : document)
                        : document;
                    },
                  },
                  {
                    name: column.description,
                    cell: ({ entry: { customer, isHanded }, posting, unplaced: revenue }) =>
                      h.div(
                        Stated(h, revenue === null ? (posting?.text ?? "") : unplaced(revenue)),
                        customer !== null &&
                          h.div
                            .class("faint small")
                            .children(customer.name === "" ? words.messages.common.erased : customer.name),
                        !isHanded && view.handedAt !== null && h.div.class("late small").children(own.states.open),
                      ),
                  },
                  { name: column.debitAccount, isShort: true, cell: ({ posting }) => posting?.debit ?? "–" },
                  { name: column.creditAccount, isShort: true, cell: ({ posting }) => posting?.credit ?? "–" },
                  {
                    name: column.amount,
                    isNumber: true,
                    cell: ({ posting, unplaced: revenue }) => {
                      const money = posting?.amount ?? revenue?.amount;
                      return money === undefined ? "" : format.money(money);
                    },
                  },
                ],
              }),
              Pager(h, before, found, (next) =>
                StaffRoute.Books.href({ search: { month, ...(only === undefined ? {} : { only }), ...next } }),
              ),
            );
          }),
        );

      /** What a file for a program lacks of the month, with the reasons. */
      const omitted = (program: string, { omissions, omitted: named }: Pick<Batch, "omissions" | "omitted">) =>
        Array.isReadonlyArrayNonEmpty(named) &&
        h.div.key(program).children(
          Unfold(
            h,
            own.omitted(format.count(omissions), program),
            Rows(h, words, {
              rows: named,
              key: ({ document, kind }) => `${kind} ${document}`,
              columns: [
                { name: column.day, isShort: true, cell: ({ day }) => Day(h, words, day) },
                { name: column.document, cell: ({ document }) => document },
                { name: column.reason, cell: ({ reason }) => own.reasons[reason] },
                { name: column.amount, isNumber: true, cell: ({ amount }) => format.money(amount) },
              ],
            }),
          ),
        );

      const files = (view: BooksMonthView) => {
        const rows: Array.NonEmptyReadonlyArray<File> = [
          { key: "all", part: undefined, entries: view.entries, handover: null },
          ...(view.open > 0 && view.handedAt !== null
            ? [{ key: "open", part: "open", entries: view.open, handover: null } as const]
            : []),
          ...Array.map(view.handovers, (handover) => ({
            key: handover.id,
            part: handover.id,
            entries: handover.entries,
            handover,
          })),
        ];
        const seesCustomers = visit.may("customers");
        const file = (label: string, name: string, href: string) =>
          LinkButton(h, { label, icon: "download", look: "text", href: addressIn(visit.site, href) })
            .attrs({ rel: "external", download: "" })
            .attr("aria-label", words.messages.common.about(label, name));
        const nameOf = ({ handover, part }: File) =>
          handover !== null
            ? `${own.states.handed} · ${format.day(format.dayOf(handover.handedAt))}`
            : part === "open"
              ? own.states.open
              : own.all;
        return Part(
          h,
          { title: own.files },
          Rows(h, words, {
            rows,
            key: ({ key }) => key,
            columns: [
              {
                name: own.entries,
                cell: (row) =>
                  h.div(
                    nameOf(row),
                    h.div
                      .class("faint small")
                      .children(
                        own.count(format.count(row.entries)),
                        row.handover?.admin && [" · ", row.handover.admin],
                      ),
                  ),
              },
              {
                name: own.files,
                cell: (row) => {
                  // What was handed over keeps the accounts that it had.
                  const isUnplaced = row.handover === null && Array.isReadonlyArrayNonEmpty(view.unplaced);
                  const query = { ...span, ...(row.part === undefined ? {} : { part: row.part }) };
                  const isForDatev = datev?.datev === "ready" && !isUnplaced;
                  return h.div
                    .class("row")
                    .children(
                      isUnplaced
                        ? own.states.unplaced
                        : datev?.isSetUp === true &&
                            file(own.journal, nameOf(row), addresses.reports.journal({ query })),
                      isForDatev && file(own.datev, nameOf(row), addresses.reports.datev({ query })),
                      isForDatev &&
                        (row.handover ?? datev).hasDebtors &&
                        seesCustomers &&
                        file(own.datevDebtors, nameOf(row), addresses.reports.datevDebtors({ query })),
                      isForDatev &&
                        datev.hasDocuments &&
                        file(own.datevDocuments, nameOf(row), addresses.reports.datevDocuments({ query })),
                      ...Array.map(seesCustomers ? exports : [], ({ label, program }) =>
                        file(
                          words.translate(label),
                          nameOf(row),
                          addresses.reports.booksExport({ params: { program }, query }),
                        ),
                      ),
                    );
                },
              },
              {
                name: null,
                cell: ({ handover }) =>
                  handover !== null &&
                  visit.may(needs) &&
                  HandoverMenu(h, {
                    key: handover.id,
                    props: {
                      subject: handover.id,
                      about: format.day(format.dayOf(handover.handedAt)),
                      entries: [
                        {
                          name: "takeBack",
                          label: own.takeBack,
                          icon: "undo",
                          isBad: true,
                          doubt: {
                            question: own.takeBackQuestion(format.day(format.dayOf(handover.handedAt))),
                            consequence: own.takeBackConsequence(format.count(handover.entries)),
                          },
                        },
                      ],
                    },
                  }),
              },
            ],
          }),
          datev?.datev === "not_set_up" && h.p.class("faint small").children(own.datevNotSetUp),
          datev !== null && datev.batch !== null && omitted("DATEV", datev.batch),
          ...Array.map(exports, ({ label, ...lacking }) => omitted(words.translate(label), lacking)),
        );
      };

      return Loaded(h, words, h.queries.month, (view) => {
        const state = stateOf(view, words.today);
        return h.section.class("stack stack-l").children(
          h.div.class("row-apart").children(
            h.h2(format.month(span.from)),
            (state === "open" || state === "changed") &&
              HandOverButton(h, {
                props: { subject: month, label: own.handOver(format.count(view.open)), look: "main", icon: "check" },
              }),
          ),
          missing(view),
          view.entries === 0
            ? Empty(h, { text: own.empty, add: null })
            : h.div.class("stack stack-l").children(
                Figures(h, [
                  [own.entries, format.number(view.entries)],
                  [own.states.open, view.open === view.entries ? "" : format.number(view.open)],
                  ...Array.flatMap(view.money, ({ fees, received, refunded, spent }) =>
                    Array.map(
                      [
                        [column.received, received],
                        [column.refunded, refunded],
                        [column.fees, fees],
                        [column.expenses, spent],
                      ] as const,
                      ([name, money]) =>
                        [
                          view.money.length > 1 ? `${name} (${money.currency.code})` : name,
                          format.money(money),
                        ] as const,
                    ),
                  ),
                ]),
                entries(view),
                files(view),
              ),
        );
      });
    },
  })
  .pipe(
    Component.provide([
      GetMonth.layer,
      ListEntries.layer,
      GetBooks.layer,
      ListExports.layer,
      HandOver.layer,
      TakeBack.layer,
    ]),
  );
