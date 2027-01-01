/** The rows of the time of a project. Those with which something can be done are ticked, to do it with several at once. */
import { Array, Number, Option, Schema, Struct } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkIconButton } from "#components/Button";
import { Icon } from "#components/Icon";
import { Chose, Chosen } from "#components/Several";
import { Day, type Mood, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { ProjectId, TimeEntryId } from "#domain/Ids";
import { minutesIn, ProjectView, stateOfTime, TimeEntryView, type TimeState } from "#domain/Projects";

import { Clock } from "../../Clock.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { StopTimer } from "./Queries.ts";
import { amountsIn } from "./Sums.ts";

const PauseButton = Action.make("PauseTimeButton", ProjectId, {
  command: StopTimer,
  args: (id) => ({ params: { id } }),
});

const Message = UiSchema.TaggedEnum({ Ticked: { ids: Schema.Array(TimeEntryId) } });

const moods = { running: "info", unbilled: "quiet", billed: "good", free: "quiet" } as const satisfies Readonly<
  Record<TimeState, Mood>
>;

/** The title of the task that somebody worked on, or null if it was none. */
export const taskOf = ({ tasks }: Pick<ProjectView, "tasks">, { taskId }: Pick<TimeEntryView, "taskId">) =>
  Option.getOrNull(
    Option.map(
      Array.findFirst(tasks, ({ id }) => id === taskId),
      Struct.get("title"),
    ),
  );

export const EntryRows = Html.component({
  name: "EntryRows",
  props: Schema.Struct({
    project: ProjectView,
    rows: Schema.Array(TimeEntryView),
    /** Those that whoever looks can change. */
    changeable: Schema.Array(TimeEntryId),
    /** Those with which they can do anything at all. */
    open: Schema.Array(TimeEntryId),
    route: StaffRoute.subset(["ProjectTime"]),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, clock: Clock, chosen: Chosen },
})
  .make({
    init: () => null,
    update: { Ticked: ($, { ids }) => $.send(Chosen, Chose({ ids })) },
    view: (h) => {
      const { chosen, clock, texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document } = messages;
      const { project: shown } = common;
      const { time: own } = texts.projects;
      const { changeable, open, project, route, rows } = h.props;
      const { params, search } = route;
      const { billing, costs, id, time } = project;
      const isBilledByTime = billing !== null && costs.terms._tag === "Hours";
      const amounts = amountsIn(project, clock.now);
      const minutes = Number.sumAll(Array.map(rows, ({ span }) => minutesIn(span, clock.now)));
      const all = Amount.sumAll(Array.flatMap(rows, (entry) => Array.fromNullishOr(amounts[entry.id])));
      const money = (amount: Amount.Amount | undefined) =>
        billing === null || amount === undefined ? "–" : format.money({ amount, currency: billing.currency });

      /** What can still be done with an entry. */
      const deedOf = (entry: TimeEntryView) => {
        if (entry.billed !== null) {
          return visit.sees("Billable")
            ? LinkIconButton(h, {
                icon: "lock",
                label: own.billed,
                isBare: true,
                href: StaffRoute.Billable.href({ params: { id: entry.billed.billableId } }),
              })
            : h.span.class("faint").attr("title", own.billed).children(Icon(h, "lock"));
        }
        if (entry.span._tag === "Running") {
          return (
            entry.admin?.id === visit.session?.id &&
            PauseButton(h, {
              key: entry.id,
              props: { subject: id, label: texts.projects.project.stop, icon: "pause", isBare: true },
            })
          );
        }
        return (
          Array.contains(changeable, entry.id) &&
          LinkIconButton(h, {
            icon: "edit",
            label: common.edit,
            isBare: true,
            href: StaffRoute.ProjectTime.href({ params, search: { ...search, edit: entry.id } }),
          })
        );
      };

      const ticking =
        chosen === null
          ? {}
          : {
              choosing: {
                chosen: Array.filter(rows, (entry) => Array.contains(chosen, entry.id)),
                name: (entry: TimeEntryView) => taskOf(project, entry) ?? own.noTask,
                isOff: (entry: TimeEntryView) => !Array.contains(open, entry.id),
                onChosen: (ticked: ReadonlyArray<TimeEntryView>) =>
                  Message.Ticked({ ids: Array.map(ticked, (entry) => entry.id) }),
              },
            };

      return Table(h, words, {
        rows,
        key: (entry) => entry.id,
        empty: { text: Array.isReadonlyArrayEmpty(time) ? own.empty : common.notFound, add: null },
        ...ticking,
        columns: [
          {
            name: shown.task,
            cell: (entry) =>
              h.div(
                h.span.class(entry.taskId === null && "faint").children(taskOf(project, entry) ?? own.noTask),
                entry.note !== "" && h.div.class("faint small").children(entry.note),
              ),
          },
          { name: own.who, cell: ({ admin }) => admin?.name ?? own.former },
          {
            name: own.day,
            cell: ({ span }) => Day(h, words, span._tag === "Day" ? span.day : format.dayOf(span.startedAt)),
          },
          {
            name: own.clock,
            cell: ({ span }) =>
              span._tag === "Clock"
                ? format.times(span)
                : span._tag === "Running"
                  ? own.since(format.time(span.startedAt))
                  : null,
          },
          {
            name: own.state,
            cell: (entry) => {
              const state = stateOfTime(entry);
              return (isBilledByTime || state === "running") && Status(h, moods[state], own[state]);
            },
          },
          {
            name: shown.duration,
            isNumber: true,
            cell: ({ span }) => format.worked(minutesIn(span, clock.now)),
          },
          ...(isBilledByTime
            ? [{ name: document.amount, isNumber: true, cell: (entry: TimeEntryView) => money(amounts[entry.id]) }]
            : []),
          { name: null, cell: deedOf },
        ],
        total: isBilledByTime ? [format.worked(minutes), money(all)] : [format.worked(minutes)],
      });
    },
  })
  .pipe(Component.provide(StopTimer.layer));
