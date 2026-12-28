/** What staff do with several things that wait at once: they say who does them, and until when. */
import { Array, Record, Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import * as Several from "#components/Several";
import { Words } from "#components/Words";
import { Refusals } from "#domain/Several";
import { Assigning, Planning, QueueEntry, type QueueRefusals, Reference } from "#domain/Workbench";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { ListAssignees } from "../planning/Assignees.ts";

export class AssignWork extends UiHttpApi.CommandService<AssignWork>()("staff/AssignWork", {
  ...commands,
  group: "planning",
  endpoint: "assignWork",
}) {}
export class ScheduleWork extends UiHttpApi.CommandService<ScheduleWork>()("staff/ScheduleWork", {
  ...commands,
  group: "planning",
  endpoint: "scheduleWork",
}) {}

/** What was said of the same things before, those that were alike together, by which it is taken back. */
export const Former = Schema.Array(Schema.Union([Assigning, Planning]));

/** What was chosen, with what staff have said of it. */
const Entries = Schema.NonEmptyArray(
  Schema.Struct({ ...Reference.fields, ...Struct.pick(QueueEntry.fields, ["assignee", "planned"]) }),
);
type Entry = (typeof Entries.Type)[number];

const referenceOf = Struct.pick(["id", "kind"]) satisfies (entry: Entry) => Reference;

const formerOf = {
  assign: (entries: ReadonlyArray<Entry>) =>
    Array.map(Record.values(Array.groupBy(entries, ({ assignee }): string => assignee?.id ?? "")), (alike) => ({
      assigneeId: alike[0].assignee?.id ?? null,
      entries: Array.map(alike, referenceOf),
    })),
  plan: (entries: ReadonlyArray<Entry>) =>
    Array.map(Record.values(Array.groupBy(entries, ({ planned }): string => planned ?? "")), (alike) => ({
      dueOn: alike[0].planned,
      entries: Array.map(alike, referenceOf),
    })),
};

const References = Schema.NonEmptyArray(Reference);
const AssignForm = Form.about("AssignForm", References, {
  input: Schema.Struct({ assigneeId: Assigning.fields.assigneeId }),
  command: AssignWork,
  args: (assigning, entries) => ({ payload: { entries, ...assigning } }),
});
const PlanForm = Form.about("PlanForm", References, {
  input: Schema.Struct({ dueOn: Planning.fields.dueOn }),
  command: ScheduleWork,
  args: (planning, entries) => ({ payload: { entries, ...planning } }),
});

const Message = UiSchema.TaggedEnum({
  Sent: { name: Schema.Literals(["assign", "plan"]), refused: Refusals(Schema.String) },
});
/** For the list, which stays while the bar goes. */
const Events = UiSchema.TaggedEnum({ Changed: { count: Schema.Int, former: Former } });

/** The list knows its rows by their IDs alone. */
const inList = (refused: typeof QueueRefusals.Type) =>
  Array.map(refused, ({ id: { id }, ...refusal }) => ({ id, ...refusal }));

const onEmit = (name: "assign" | "plan") => ({
  Sent: ({ result }: { readonly result: typeof QueueRefusals.Type }) => Message.Sent({ name, refused: inList(result) }),
});

export const QueueActions = Html.component({
  name: "QueueActions",
  props: Schema.Struct({ route: StaffRoute.subset(["Queue"]), chosen: Entries }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
  queries: {
    colleagues: {
      query: ListAssignees,
      args: ({ props: { chosen, route } }) => {
        if (route.search.form !== "assign") return undefined;
        const [{ kind }] = chosen;
        // Whoever may not have some of several kinds is refused for these alone.
        return { query: Array.every(chosen, (one) => one.kind === kind) ? { kind } : {} };
      },
    },
  },
})
  .make({
    init: () => null,
    update: {
      Sent: ($, { name, refused }) => {
        const done = Array.filter($.props.chosen, ({ id }) => !Array.some(refused, (one) => one.id === id));
        const next = $.run(Close.make({ name: "form" }).pipe(Command.asNoop)).send(
          Several.Chosen,
          Several.Worked({ refused, isTold: true }),
        );
        return Array.isReadonlyArrayEmpty(done)
          ? next
          : next.emit(Events.Changed({ count: done.length, former: formerOf[name](done) }));
      },
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { save } = words.messages.common;
      const { chosen, route } = h.props;
      const subject = Array.map(chosen, referenceOf);
      const { queue: own } = texts.overview;
      const { todos } = texts.planning;
      const { form: open } = route.search;
      const back = StaffRoute.Queue.href({ search: Struct.omit(route.search, ["form"]) });
      const form = {
        assign: () =>
          Loaded(h, words, h.queries.colleagues, (colleagues) =>
            AssignForm(h, {
              props: { subject, initial: { assigneeId: null }, success: null },
              onEmit: onEmit("assign"),
              view: (within) => {
                const fields = Fields.of(h, words, within);
                return fields.form(
                  fields.optionalSelect(fields.cell("assigneeId"), {
                    label: todos.assignee,
                    none: todos.nobody,
                    options: Array.map(colleagues, ({ id, name }) => ({ value: id, label: name })),
                  }),
                  fields.finish(save, back),
                );
              },
            }),
          ),
        plan: () =>
          PlanForm(h, {
            props: { subject, initial: { dueOn: words.today }, success: null },
            onEmit: onEmit("plan"),
            view: (within) => {
              const fields = Fields.of(h, words, within);
              return fields.form(
                h.p(own.planHint),
                fields.optionalDay(fields.cell("dueOn"), { label: todos.dueOn }),
                fields.finish(save, back),
              );
            },
          }),
      };
      const opening = (name: keyof typeof form) =>
        LinkButton(h, {
          label: own[name],
          look: "text",
          href: StaffRoute.Queue.href({ search: { ...route.search, form: name } }),
        }).key(name);
      return h.div.class("as-is").children(
        opening("assign"),
        opening("plan"),
        Front(h, {
          props: { name: "form", title: open === undefined ? null : own[open] },
          slots: { form: open === undefined ? null : form[open]() },
        }),
      );
    },
  })
  .pipe(Component.provide([ListAssignees.layer, AssignWork.layer, ScheduleWork.layer, Close.layer]));
