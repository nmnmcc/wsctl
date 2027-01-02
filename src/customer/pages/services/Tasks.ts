/** What the server does for a website again and again. */
import { Array, Option, Schema } from "effect";
import { Command, Component, Query, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { known } from "#components/Everything";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Breaking } from "#components/Show";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { addDays } from "#domain/CalendarDate";
import { ServiceId } from "#domain/Ids";
import { Repetition, repetitionOf } from "#domain/Repetition";
import { OwnServiceView } from "#domain/Services";
import { NewSiteTask } from "#domain/SiteTools";
import { someSunday } from "#domain/WorkTime";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { commands, outside } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { hrefOf, visit } from "./Address.ts";

const group = "siteTools";
const TasksTag = Query.Tag("siteTasks");

class ListTasks extends UiHttpApi.QueryService<ListTasks>()("customer/ListSiteTasks", {
  ...outside,
  group,
  endpoint: "tasks",
  staleTime: "5 minutes",
  tags: [...known.tags, TasksTag],
}) {}

const changing = { ...commands, group, invalidates: () => [TasksTag] } as const;
class AddTask extends UiHttpApi.CommandService<AddTask>()("customer/AddSiteTask", {
  ...changing,
  endpoint: "addTask",
}) {}
class RemoveTask extends UiHttpApi.CommandService<RemoveTask>()("customer/RemoveSiteTask", {
  ...changing,
  endpoint: "removeTask",
}) {}

const TaskForm = Form.about("SiteTaskForm", ServiceId, {
  input: NewSiteTask,
  command: AddTask,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});
const RemoveButton = Action.make("RemoveSiteTask", Schema.Struct({ id: ServiceId, task: Schema.String }), {
  command: RemoveTask,
  args: (params) => ({ params }),
});

/** What most tasks need. Any other schedule is written as cron has it. */
const usual = ["*/5 * * * *", "*/15 * * * *", "0 * * * *", "0 3 * * *", "0 3 * * 1", "0 3 1 * *"];

/** When a task runs, in words. What only cron can say stays as it is. */
const inWords = ({ format }: Wording, { every }: CustomerTexts["services"]["tools"]["schedule"], schedule: string) =>
  Option.match(repetitionOf(schedule), {
    onNone: () => null,
    onSome: Repetition.$match({
      Minutes: (each) => every.minutes(format.count(each.every)),
      Hourly: ({ minute }) => every.hour(`${minute}`),
      Daily: ({ at }) => every.day(format.clock(at)),
      Weekly: ({ at, weekday }) => every.week(format.weekday(addDays(someSunday, weekday), "long"), format.clock(at)),
      Monthly: ({ at, day }) => every.month(`${day}`, format.clock(at)),
    }),
  });

const Message = UiSchema.TaggedEnum({ Added: {} });

export const Tasks = Html.component({
  name: "SiteTasks",
  props: Schema.Struct({
    service: OwnServiceView,
    /** Whether the form for a new one stands in front of the page. */
    isAdding: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { found: { query: ListTasks, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    // Goes back to the page behind the form.
    update: { Added: ($) => $.run(visit($.props.service, "tools").pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { common } = words.messages;
      const { schedule: own } = texts.services.tools;
      const { isAdding, service } = h.props;
      const { id } = service;
      return h.div.children(
        Part(
          h,
          {
            title: own.title,
            more: h.a
              .attrs({
                href: hrefOf(service, "tools", { form: "task" }),
                "aria-label": common.about(common.new, own.one),
              })
              .children(common.new),
          },
          Loaded(h, words, h.queries.found, ({ tasks }) =>
            Table(h, words, {
              rows: tasks,
              key: (task) => task.id,
              empty: { text: own.none, add: null },
              columns: [
                {
                  name: own.when,
                  cell: ({ schedule }) => {
                    const said = inWords(words, own, schedule);
                    return said === null ? h.code(schedule) : h.span.attr("title", schedule).children(said);
                  },
                },
                { name: own.command, cell: ({ command }) => h.code(Breaking(h, command)) },
                {
                  name: null,
                  cell: ({ command, id: task }) =>
                    RemoveButton(h, {
                      key: task,
                      props: {
                        subject: { id, task },
                        label: common.remove,
                        look: "text",
                        object: command,
                        doubt: { question: own.removal, consequence: command },
                        success: own.removed,
                      },
                    }),
                },
              ],
            }),
          ),
        ),
        Front(h, {
          props: { title: isAdding ? own.create : null, name: "form" },
          slots: {
            form:
              isAdding &&
              TaskForm(h, {
                props: { subject: id, initial: { schedule: "0 3 * * *", command: "" }, success: own.done },
                onEmit: { Sent: () => Message.Added() },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  const schedule = fields.cell("schedule");
                  const isUsual = Array.contains(usual, schedule.value);
                  return fields.form(
                    // Both are about the same, so that whoever chooses sees what cron gets, and can go on from there.
                    fields.select<string>(
                      { ...schedule, path: `${schedule.path}.usual` },
                      {
                        label: own.when,
                        hint: own.zone,
                        options: [
                          ...Array.map(usual, (value) => ({ value, label: inWords(words, own, value) ?? value })),
                          ...(isUsual
                            ? []
                            : [{ value: schedule.value, label: inWords(words, own, schedule.value) ?? own.other }]),
                        ],
                      },
                    ),
                    fields.text(schedule, { label: own.cron, hint: own.fields }),
                    h.div.class("code").children(fields.text(fields.cell("command"), { label: own.command })),
                    fields.submit(common.add),
                  );
                },
              }),
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ListTasks.layer, AddTask.layer, RemoveTask.layer]));
