/** The entries of the time of a project, narrowed down by the address, with what all that are shown come to, and the form for one of them. */
import { Array, Order, Schema, String, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Doubt } from "#components/Doubt";
import { Editing } from "#components/Editing";
import * as Fields from "#components/Fields";
import { Filter, FilterChoice, FilterText } from "#components/Filter";
import * as Form from "#components/Form";
import { Opening } from "#components/Opening";
import { Several, Worked, Chosen } from "#components/Several";
import { Words } from "#components/Words";
import { ProjectId, TimeEntryId } from "#domain/Ids";
import { ProjectView, stateOfTime, type TimeEntryView, TimeInput, type TimeSpan, TimeState } from "#domain/Projects";
import { Refusals } from "#domain/Several";
import { Colleague } from "#domain/Support";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { BillingTicked } from "./Billing.ts";
import { EntryRows, taskOf } from "./EntryRows.ts";
import { workersIn } from "./Queries.ts";
import { billableIn } from "./Sums.ts";
import { blankTime, TimeFields } from "./TimeFields.ts";

const of = { ...commands, group: "projects" } as const;

class EnterTime extends UiHttpApi.CommandService<EnterTime>()("staff/EnterTime", { ...of, endpoint: "enterTime" }) {}
class EditTime extends UiHttpApi.CommandService<EditTime>()("staff/EditTime", { ...of, endpoint: "editTime" }) {}
class RemoveTime extends UiHttpApi.CommandService<RemoveTime>()("staff/RemoveTime", {
  ...of,
  endpoint: "removeTime",
}) {}
class RemoveSomeTime extends UiHttpApi.CommandService<RemoveSomeTime>()("staff/RemoveSomeTime", {
  ...of,
  endpoint: "removeSomeTime",
}) {}

const Of = Schema.Struct({ id: ProjectId, entryId: TimeEntryId });

const EnterForm = Form.about("EnterTimeForm", ProjectId, {
  input: TimeInput,
  command: EnterTime,
  args: (payload, id) => ({ params: { id }, payload }),
});
const EditForm = Form.about("EditTimeForm", Of, {
  input: TimeInput,
  command: EditTime,
  args: (payload, params) => ({ params, payload }),
});
const RemoveButton = Action.make("RemoveTimeButton", Of, { command: RemoveTime, args: (params) => ({ params }) });

const Some = Schema.Struct({ id: ProjectId, entries: Schema.Array(TimeEntryId) });
const RemoveSomeButton = Action.make("RemoveSomeTimeButton", Some, {
  command: RemoveSomeTime,
  args: ({ entries, id }) => ({ params: { id }, payload: { entries } }),
});

/** Deletes what is ticked, and leaves ticked what was refused. */
const RemoveTicked = Html.component({
  name: "RemoveTicked",
  props: Schema.Struct({ subject: Some, label: Schema.String, doubt: Doubt }),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({ Done: { refused: Refusals(TimeEntryId) } }),
}).make({
  init: () => null,
  update: { Done: ($, { refused }) => $.send(Chosen, Worked({ refused })) },
  view: (h) =>
    RemoveSomeButton(h, {
      props: { ...h.props, look: "bad" },
      onEmit: { Done: ({ result }) => ({ _tag: "Done", refused: result }) },
    }),
});

const Message = UiSchema.TaggedEnum({ Closed: {} });

const { ProjectTime: address } = Router.navigable(StaffRoute);

const ids = (entries: ReadonlyArray<TimeEntryView>) => Array.map(entries, (entry) => entry.id);

/** What runs stands above the rest. */
const runningFirst = Order.mapInput(Order.Boolean, ({ span }: TimeEntryView) => span._tag !== "Running");

/** An entry that can be changed, which one that still runs cannot. */
interface Changeable extends TimeEntryView {
  readonly admin: Colleague;
  readonly span: TimeSpan;
}

export const ProjectEntries = Html.component({
  name: "ProjectEntries",
  props: Schema.Struct({
    project: ProjectView,
    route: StaffRoute.subset(["ProjectTime"]),
    workers: Schema.Array(Colleague),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: {
      Closed: ($) => {
        const { params, search } = $.props.route;
        return $.run(address.push({ params, search: Struct.omit(search, ["edit"]) }).pipe(Command.asNoop));
      },
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common } = messages;
      const { project: shown } = common;
      const { time: own } = texts.projects;
      const { project, workers } = h.props;
      const { params, search } = h.props.route;
      const { id } = params;
      const { billing, costs, tasks, time } = project;
      const back = StaffRoute.ProjectTime.href({ params, search: Struct.omit(search, ["edit"]) });
      const me = visit.session?.id;
      const people = visit.may("projects.edit") ? workersIn(workers, visit.session) : null;
      const isBilledByTime = billing !== null && costs.terms._tag === "Hours";
      const sought = String.toLowerCase(String.trim(search.search ?? ""));
      const rows = Array.sort(
        Array.filter(
          time,
          (entry) =>
            Array.some([taskOf(project, entry) ?? "", entry.note], (text) =>
              String.includes(sought)(String.toLowerCase(text)),
            ) &&
            (search.person === undefined || entry.admin?.id === search.person) &&
            (search.task === undefined || (entry.taskId ?? "none") === search.task) &&
            (search.state === undefined || stateOfTime(entry) === search.state),
        ),
        runningFirst,
      );
      const admins = Array.flatMap(time, ({ admin }) => (admin === null ? [] : [admin]));
      const worked = Array.dedupeWith(admins, (one, other) => one.id === other.id);
      const changeable = Array.flatMap(time, (entry): ReadonlyArray<Changeable> => {
        const { admin, billed, span } = entry;
        const isTheirs = admin !== null && (admin.id === me || visit.may("projects.edit"));
        return isTheirs && billed === null && span._tag !== "Running" ? [{ ...entry, admin, span }] : [];
      });

      const billable = ids(visit.may("projects.bill") ? Array.flatten(billableIn(project)) : []);
      const open = Array.union(billable, ids(changeable));

      return h.div.class("stack").children(
        Array.isReadonlyArrayNonEmpty(time) &&
          Filter(
            h,
            FilterText({ label: common.search, name: "search", value: search.search }),
            FilterChoice({
              label: own.who,
              name: "person",
              value: search.person,
              options: Array.map(worked, ({ id: value, name: label }) => ({ value, label })),
            }),
            FilterChoice({
              label: shown.task,
              name: "task",
              value: search.task,
              options: [
                ...Array.map(tasks, (task) => ({ value: task.id, label: task.title })),
                { value: "none", label: own.noTask },
              ],
            }),
            isBilledByTime &&
              FilterChoice({
                label: own.state,
                name: "state",
                value: search.state,
                options: Array.map(TimeState.literals, (value) => ({ value, label: own[value] })),
              }),
          ),
        Several(
          h,
          words,
          {
            rows,
            name: (entry) => taskOf(project, entry) ?? own.noTask,
            actions:
              Array.isReadonlyArrayNonEmpty(Array.intersection(ids(rows), open)) &&
              ((chosen) => {
                const gone = Array.intersection(ids(changeable), ids(chosen));
                return [
                  Array.isReadonlyArrayNonEmpty(Array.intersection(billable, ids(chosen))) &&
                    Opening(h, {
                      key: "bill",
                      props: {
                        label: texts.projects.forms.bill,
                        href: StaffRoute.ProjectTime.href({ params, search: { ...search, form: "bill" } }),
                        needs: "projects.bill",
                      },
                    }),
                  Array.isReadonlyArrayNonEmpty(gone) &&
                    RemoveTicked(h, {
                      key: "remove",
                      props: {
                        subject: { id, entries: gone },
                        label: common.remove,
                        doubt: {
                          question: own.removeMany(format.count(gone.length)),
                          consequence: own.removeConsequence,
                        },
                      },
                    }),
                ];
              }),
          },
          EntryRows(h, { props: { project, rows, open, changeable: ids(changeable), route: h.props.route } }),
          BillingTicked(h, { props: { project, route: h.props.route } }),
        ),
        Editing(h, search.edit, changeable, {
          adding: {
            title: own.enter,
            form: () =>
              me === undefined
                ? h.div()
                : EnterForm(h, {
                    props: { subject: id, initial: blankTime(me, words.today) },
                    onEmit: { Sent: () => Message.Closed() },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        ...TimeFields(h, h.reads, form, project, people),
                        fields.finish(common.save, back),
                      );
                    },
                  }),
          },
          changing: {
            title: own.edit,
            form: ({ admin, id: entryId, isCharged, note, span, taskId }) =>
              EditForm(h, {
                props: {
                  subject: { id, entryId },
                  initial: { adminId: admin.id, taskId, span, note, isCharged },
                },
                onEmit: { Sent: () => Message.Closed() },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    ...TimeFields(h, h.reads, form, project, people),
                    fields.finish(
                      common.save,
                      back,
                      undefined,
                      RemoveButton(h, {
                        props: {
                          subject: { id, entryId },
                          label: common.remove,
                          look: "bad",
                          doubt: { question: own.removeQuestion, consequence: own.removeConsequence },
                        },
                      }),
                    ),
                  );
                },
              }),
          },
        }),
      );
    },
  })
  .pipe(Component.provide([EnterTime.layer, EditTime.layer, RemoveTime.layer, RemoveSomeTime.layer]));
