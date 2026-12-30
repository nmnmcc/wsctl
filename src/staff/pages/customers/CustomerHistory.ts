/** What happened with a customer: what was done, which mails went out, and what has failed, the latest first. */
import { Array, Option, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import { Loaded } from "#components/Loaded";
import { Beside, Part, PartLink } from "#components/Record";
import { Recent, Said } from "#components/Show";
import { FileBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import type { Activity } from "#domain/Activity";
import { doingsIn, EventArea, isAmong } from "#domain/Hooks";
import { doingsOf, RecordPart, type TimelineEntry } from "#domain/Logs";
import { relatedIn } from "#domain/Matter";

import { GetHistory } from "../../History.ts";
import { pageOf } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { actorOf, entryName } from "../logs/EntryTexts.ts";
import { FileName } from "./FileName.ts";
import { CustomerPage, GetCustomer } from "./Frame.ts";
import { AddForm, AddNote, ListNoteColleagues, noteField } from "./NoteWriting.ts";
import { ListCustomerFiles } from "./Records.ts";
import { partNames } from "./RecordViews.ts";

/** So many files stand beside the history. */
const newest = 5;

/** In which part of the records something is. */
const partOf = (activity: Activity) =>
  Array.findFirst(RecordPart.literals, (part) => isAmong(activity, doingsOf(part)));
/** The same for what is in none, such as an order: in which part of wsctl it was done. */
const areaOf = (activity: Activity) => Array.findFirst(EventArea.literals, (area) => isAmong(activity, doingsIn(area)));

export const CustomerHistory = Html.component({
  name: "CustomerHistory",
  props: Schema.Struct({ route: StaffRoute.subset(["CustomerHistory"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    customer: { query: GetCustomer, args: ({ props: { route } }) => ({ params: route.params }) },
    history: {
      query: GetHistory,
      args: ({ props: { route } }) => ({
        params: { kind: "Customer" as const, id: route.params.id },
        query: { ...route.search, only: "deeds" as const },
      }),
    },
    files: { query: ListCustomerFiles, args: ({ props: { route } }) => ({ params: { id: route.params.id } }) },
    colleagues: {
      query: ListNoteColleagues,
      args: ({ reads: { visit } }) => (visit.may("customers.change") ? {} : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common } = words.messages;
      const { customers, logs, permissions, titles } = texts;
      const { params, search } = h.props.route;
      const { before, ...filter } = search;
      const names = partNames(texts);
      const nameOf = entryName(h.reads);
      const kindOf = (entry: TimelineEntry) =>
        entry._tag === "Mail"
          ? names.mails
          : entry._tag !== "Activity"
            ? logs.kinds[entry._tag]
            : Option.match(partOf(entry.activity), {
                onSome: (part) => names[part],
                onNone: () => Option.getOrNull(Option.map(areaOf(entry.activity), (area) => permissions.areas[area])),
              });
      /** The page of what an entry is about, for whoever may open that. */
      const wayTo = (entry: TimelineEntry): string | undefined => {
        if (entry._tag === "Mail") return StaffRoute.CustomerMail.href({ params: { ...params, mail: entry.id } });
        if (entry._tag === "Failure") {
          return visit.sees("Failure") ? StaffRoute.Failure.href({ params: { id: entry.id } }) : undefined;
        }
        if (entry._tag !== "Activity") return undefined;
        const page = Option.getOrUndefined(Array.head(Array.map(relatedIn(entry.activity), pageOf)));
        return page !== undefined && visit.sees(page.tag) ? page.href : undefined;
      };
      return CustomerPage(
        h,
        h.reads,
        h.queries.customer,
        "CustomerHistory",
        ({ id }) =>
          h.div.class("stack stack-l").children(
            visit.may("customers.change") &&
              AddForm(h, {
                props: { subject: id, success: customers.notes.added, initial: { text: "", sticky: false } },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    noteField(h, h.reads, fields, h.queries.colleagues, 3),
                    h.div.class("row-apart").children(
                      fields.checkbox(fields.cell("sticky"), { label: customers.notes.stick }),
                      h.div.class("row").children(
                        visit.sees("NewMail") &&
                          LinkButton(h, {
                            label: customers.customer.write,
                            href: StaffRoute.NewMail.href({ search: { customer: id } }),
                          }),
                        LinkButton(h, {
                          label: customers.files.add,
                          href: StaffRoute.CustomerFiles.href({ params, search: { edit: "new" } }),
                        }),
                        fields.submit(common.save),
                      ),
                    ),
                  );
                },
              }),
            Beside(
              h,
              [
                Loaded(h, words, h.queries.files, (files) => {
                  const rows = Array.take(files, newest);
                  return Part(
                    h,
                    {
                      title: titles.CustomerFiles,
                      more: PartLink(h, words, {
                        href: StaffRoute.CustomerFiles.href({ params }),
                        label: common.seeAll,
                        of: titles.CustomerFiles,
                      }),
                    },
                    Table(h, words, {
                      rows,
                      key: (file) => file.id,
                      empty: { text: customers.files.empty, add: null },
                      columns: [
                        { name: customers.files.title, cell: (file) => FileName(h, words, visit.site, id, file) },
                        {
                          name: customers.files.state,
                          isShort: true,
                          cell: ({ standing }) => FileBadge(h, words, standing),
                        },
                      ],
                    }),
                  );
                }),
              ],
              Loaded(h, words, h.queries.history, (history) =>
                h.div.class("stack").children(
                  Table(h, words, {
                    rows: history.entries,
                    key: (entry) => entry.id,
                    empty: { add: null },
                    columns: [
                      { name: logs.when, isShort: true, cell: ({ createdAt }) => Recent(h, words, createdAt) },
                      ...(search.part === undefined ? [{ name: logs.kind, isShort: true, cell: kindOf }] : []),
                      {
                        name: logs.entry,
                        isName: true,
                        cell: (entry) => {
                          const href = wayTo(entry);
                          const name = Said(h, nameOf(entry));
                          return href === undefined ? name : h.a.attr("href", href).children(name);
                        },
                      },
                      {
                        name: logs.by,
                        cell: (entry) =>
                          entry._tag === "Mail" ? logs.mailTo(entry.recipient) : actorOf(h.reads, entry),
                      },
                    ],
                  }),
                  Pager(h, before, history, (more) =>
                    StaffRoute.CustomerHistory.href({ params, search: { ...filter, ...more } }),
                  ),
                ),
              ),
            ),
          ),
        search.part ?? null,
      );
    },
  })
  .pipe(
    Component.provide([
      GetCustomer.layer,
      GetHistory.layer,
      ListCustomerFiles.layer,
      ListNoteColleagues.layer,
      AddNote.layer,
    ]),
  );
