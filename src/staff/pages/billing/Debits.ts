/** The debits that the operator collects through their own bank: what waits, the files for the bank, and each debit. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Day } from "#components/Show";
import { Table } from "#components/Table";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { DebitState, NewDebitFile } from "#domain/Debits";
import { DebitFileId } from "#domain/Ids";
import { GatewayName } from "#domain/Modules";
import { moduleName } from "#localization/Cells";

import { commands, queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DebitFileBadge, DebitTable, GiveBack, LeaveOut, Returning } from "./DebitTable.ts";

const group = "debits";

class ListDebits extends UiHttpApi.QueryService<ListDebits>()("staff/ListDebits", {
  ...queries,
  group,
  endpoint: "list",
}) {}
class ListWaiting extends UiHttpApi.QueryService<ListWaiting>()("staff/ListWaitingDebits", {
  ...queries,
  group,
  endpoint: "waiting",
}) {}
class ListFiles extends UiHttpApi.QueryService<ListFiles>()("staff/ListDebitFiles", {
  ...queries,
  group,
  endpoint: "files",
}) {}
class MakeFile extends UiHttpApi.CommandService<MakeFile>()("staff/MakeDebitFile", {
  ...commands,
  group,
  endpoint: "make",
}) {}

const FileForm = Form.about("DebitFileForm", GatewayName, {
  input: NewDebitFile,
  command: MakeFile,
  args: (payload) => ({ payload }),
});

const Message = UiSchema.TaggedEnum({ Made: { id: DebitFileId }, Returned: {} });

const { DebitFile: filePage, Debits: address } = Router.navigable(StaffRoute);

export const Debits = Html.component({
  name: "Debits",
  props: Schema.Struct({ route: StaffRoute.subset(["Debits"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    debits: {
      query: ListDebits,
      args: ({ props: { route } }) => ({ query: Struct.pick(route.search, ["state", "before"]) }),
    },
    waiting: { query: ListWaiting, args: () => ({}) },
    files: {
      query: ListFiles,
      args: ({ props: { route } }) => ({
        query: route.search.files === undefined ? {} : { before: route.search.files },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: {
      Made: ($, { id }) => $.run(filePage.push({ params: { id } }).pipe(Command.asNoop)),
      Returned: ($) =>
        $.run(address.push({ search: Struct.omit($.props.route.search, ["returned"]) }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document } = messages;
      const { billing, sales, titles } = texts;
      const { debits: own } = billing;
      const { returned, ...search } = h.props.route.search;
      const mayChange = visit.may("billing.change");
      const waiting = Option.getOrElse(AsyncResult.value(h.queries.waiting), Array.empty);

      const next = Array.map(waiting, ({ count, day, dueOn, gateway, total }) =>
        h.div
          .class("card stack")
          .key(gateway)
          .children(
            Figures(h, [
              [billing.money.processor, moduleName(gateway, words.naming)],
              [own.debits, format.number(count)],
              [document.total, format.money(total)],
              [own.dueOn, Day(h, words, dueOn)],
            ]),
            mayChange &&
              FileForm(h, {
                key: gateway,
                props: { subject: gateway, initial: { gateway, day }, success: null },
                onEmit: { Sent: ({ result }) => Message.Made({ id: result }) },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(fields.day(fields.cell("day"), { label: own.day }), fields.submit(own.create));
                },
              }),
          ),
      );

      const tab = (state: DebitState | undefined, label: string) => ({
        label,
        isCurrent: search.state === state,
        href: StaffRoute.Debits.href({ search: state === undefined ? {} : { state } }),
      });

      return Page(h, {
        props: { title: titles.Debits },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            Array.isReadonlyArrayNonEmpty(next) && Part(h, { title: own.waiting }, ...next),
            Part(
              h,
              { title: own.allFiles },
              Loaded(h, words, h.queries.files, (files) =>
                h.div.class("stack").children(
                  Table(h, words, {
                    rows: files.entries,
                    key: ({ id }) => id,
                    empty: { add: null },
                    columns: [
                      {
                        name: titles.DebitFile,
                        isName: true,
                        cell: ({ id, name }) =>
                          h.a.attr("href", StaffRoute.DebitFile.href({ params: { id } })).children(name),
                      },
                      { name: own.day, cell: ({ day }) => Day(h, words, day) },
                      { name: sales.state, cell: ({ state }) => DebitFileBadge(h, texts, state) },
                      { name: own.debits, isNumber: true, cell: ({ count }) => format.number(count) },
                      { name: document.total, isNumber: true, cell: ({ total }) => format.money(total) },
                      {
                        name: own.returned,
                        isNumber: true,
                        cell: ({ returned: lost }) => (lost.amount === 0 ? null : format.money(lost)),
                      },
                    ],
                  }),
                  Pager(
                    h,
                    search.files,
                    files,
                    ({ before }) =>
                      StaffRoute.Debits.href({
                        search: {
                          ...Struct.omit(search, ["files"]),
                          ...(before === undefined ? {} : { files: before }),
                        },
                      }),
                    { about: own.allFiles },
                  ),
                ),
              ),
            ),
            Part(
              h,
              { title: own.debits },
              Views(h, sales.state, [
                tab(undefined, common.all),
                ...Array.map(DebitState.literals, (state) => tab(state, own.states[state])),
              ]),
              Loaded(h, words, h.queries.debits, (debits) =>
                h.div.class("stack").children(
                  DebitTable(h, h.reads, {
                    debits: debits.entries,
                    returning: (id) => StaffRoute.Debits.href({ search: { ...search, returned: id } }),
                  }),
                  Pager(
                    h,
                    search.before,
                    debits,
                    (more) => StaffRoute.Debits.href({ search: { ...Struct.omit(search, ["before"]), ...more } }),
                    { about: own.debits },
                  ),
                ),
              ),
            ),
            Returning(h, h.reads, {
              id: mayChange ? returned : undefined,
              back: StaffRoute.Debits.href({ search }),
              onSent: Message.Returned(),
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListDebits.layer,
      ListWaiting.layer,
      ListFiles.layer,
      MakeFile.layer,
      LeaveOut.layer,
      GiveBack.layer,
    ]),
  );
