/**
 * Lists of tasks that a project can begin with or take later, each task due some working days after it began. A list can
 * belong to a product, and then a project begins with it whenever that is ordered.
 */
import { Array, Number, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Lines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Panes } from "#components/Panes";
import { Head, Part } from "#components/Record";
import { Sorting } from "#components/Sorting";
import { Words } from "#components/Words";
import { TaskListId } from "#domain/Ids";
import { ProjectWay, TaskListInput, TaskListItem } from "#domain/Projects";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListTaskLists, ListWorkers, workersIn } from "./Queries.ts";

const of = { ...commands, group: "projectSetup" } as const;

class ListProducts extends UiHttpApi.QueryService<ListProducts>()("staff/ListTaskListProducts", {
  ...queries,
  group: "projectSetup",
  endpoint: "taskListProducts",
}) {}
class AddList extends UiHttpApi.CommandService<AddList>()("staff/AddTaskList", { ...of, endpoint: "addTaskList" }) {}
class EditList extends UiHttpApi.CommandService<EditList>()("staff/EditTaskList", {
  ...of,
  endpoint: "editTaskList",
}) {}
class RemoveList extends UiHttpApi.CommandService<RemoveList>()("staff/RemoveTaskList", {
  ...of,
  endpoint: "removeTaskList",
}) {}

const Written = Schema.Struct({
  ...TaskListInput.fields,
  /** Each task has a number that it keeps, wherever it goes. */
  tasks: Schema.Array(Schema.Struct({ ...TaskListItem.fields, row: Schema.Int })).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100),
  ),
});
const listOf = ({ tasks, ...list }: typeof Written.Type): TaskListInput => ({
  ...list,
  tasks: Array.map(tasks, Struct.omit(["row"])),
});

const AddForm = Form.make("AddTaskListForm", {
  input: Written,
  command: AddList,
  args: (list) => ({ payload: listOf(list) }),
});
const EditForm = Form.about("EditTaskListForm", TaskListId, {
  input: Written,
  command: EditList,
  args: (list, id) => ({ params: { id }, payload: listOf(list) }),
});

const all = StaffRoute.TaskLists.href();

const RemoveButton = Action.make("RemoveTaskListButton", TaskListId, {
  command: RemoveList,
  args: (id) => ({ params: { id } }),
  backTo: () => all,
});

const blankTask = (row: number) => ({ title: "", days: null, assigneeId: null, row });
const blank: typeof Written.Encoded = {
  name: "",
  productId: null,
  way: "Hours",
  responsible: null,
  tasks: [blankTask(0)],
};
const filled = Form.filled(Written);

const Message = UiSchema.TaggedEnum({ Added: { id: TaskListId }, Saved: {} });

const { TaskLists: address } = Router.navigable(StaffRoute);

export const TaskLists = Html.component({
  name: "TaskLists",
  props: Schema.Struct({ route: StaffRoute.subset(["TaskLists"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    lists: { query: ListTaskLists, args: () => ({}) },
    products: { query: ListProducts, args: () => ({}) },
    workers: { query: ListWorkers, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: {
      Added: ($, { id }) => $.run(address.push({ search: { edit: id } }).pipe(Command.asNoop)),
      Saved: ($) => $.model,
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, translate } = words;
      const { common, vocabulary } = messages;
      const { lists: own, project } = texts.projects;
      const { edit } = h.props.route.search;
      const needed = AsyncResult.all({
        lists: h.queries.lists,
        products: h.queries.products,
        workers: h.queries.workers,
      });

      return Page(h, {
        props: { title: texts.titles.TaskLists },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                LinkButton(h, {
                  label: own.add,
                  icon: "add",
                  href: StaffRoute.TaskLists.href({ search: { edit: "new" } }),
                }),
              ],
            }),
            Loaded(h, words, needed, ({ lists, products, workers }) => {
              const holders = workersIn(workers, visit.session);

              const inputs = (form: Fields.Parts<typeof Written.Encoded>) => {
                const fields = Fields.of(h, words, form);
                const tasks = fields.cell("tasks");
                const last = Array.reduce(tasks.value, 0, (most, { row }) => Number.max(most, row));
                return fields.sections(
                  h.div.class("columns columns-s").children(
                    fields.text(fields.cell("name"), { label: own.name }),
                    fields.optionalSelect(fields.cell("productId"), {
                      label: own.product,
                      options: Array.map(products, ({ id, name, price }) => ({
                        value: id,
                        label: price === null ? translate(name) : own.priced(translate(name), format.money(price)),
                      })),
                    }),
                    fields.select(fields.cell("way"), {
                      label: vocabulary.projectField.terms,
                      options: Array.map(ProjectWay.literals, (way) => ({
                        value: way,
                        label: vocabulary.projectTerms[way],
                      })),
                    }),
                    fields.optionalSelect(fields.cell("responsible"), {
                      label: own.responsible,
                      none: project.nobody,
                      options: [{ value: "fewest", label: own.fewest }, ...holders],
                    }),
                  ),
                  Part(
                    h,
                    { title: own.tasks, more: fields.changes(own.addTask, Form.added(tasks, blankTask(last + 1))) },
                    h.div.class("task-rows unlabelled").children(
                      h.div
                        .class("task-row task-row-held task-heads")
                        .attr("aria-hidden", "true")
                        .children(h.span(common.project.task), h.span(own.days), h.span(own.holder)),
                      form.control(h, tasks.path, (within, tell) => {
                        const inner = Fields.of(within, words, form);
                        const rows = Form.entriesOf(tasks);
                        return Sorting(within, words, {
                          rows: Array.map(tasks.value, ({ row, title }, index) => ({
                            id: `${row}`,
                            name: title === "" ? fields.numberOf(index) : title,
                          })),
                          moved: (from, to) => tell(Form.arranged(tasks, from, to)),
                          row: (index) => {
                            const row = rows[index];
                            if (row === undefined) return null;
                            return within.div.class("task-row task-row-held").children(
                              inner.text(Form.at(row, "title"), { label: common.project.task }),
                              inner.optionalInteger(Form.at(row, "days"), {
                                label: own.days,
                                unit: texts.setup.settings.units.days(format.count(row.value.days ?? 0)),
                              }),
                              inner.optionalSelect(Form.at(row, "assigneeId"), {
                                label: own.holder,
                                none: own.asProject,
                                options: holders,
                              }),
                              inner.changesBeside(
                                "delete",
                                common.takeOut,
                                fields.numberOf(index),
                                Form.removed(tasks, index),
                                tasks.value.length > 1,
                              ),
                            );
                          },
                        });
                      }),
                    ),
                  ),
                  fields.finish(common.save, all),
                );
              };

              const list =
                edit === undefined ? lists[0] : Option.getOrUndefined(Array.findFirst(lists, ({ id }) => id === edit));
              const adding = () =>
                h.section.class("stack stack-l").children(
                  h.h2(own.add),
                  AddForm(h, {
                    props: { subject: null, initial: blank },
                    onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                    view: inputs,
                  }),
                );
              const changing = ({ id, name, tasks, ...values }: (typeof lists)[number]) =>
                h.section.class("stack stack-l").children(
                  h.div.class("row-apart").children(
                    h.h2(name),
                    RemoveButton(h, {
                      key: id,
                      props: {
                        subject: id,
                        label: common.remove,
                        doubt: { question: own.removeQuestion(name), consequence: own.removeConsequence },
                      },
                    }),
                  ),
                  EditForm(h, {
                    key: id,
                    props: {
                      subject: id,
                      initial: filled({
                        name,
                        ...Struct.pick(values, ["productId", "responsible", "way"]),
                        tasks: Array.map(tasks, (task, row) => ({ ...task, row })),
                      }),
                    },
                    onEmit: { Sent: () => Message.Saved() },
                    view: inputs,
                  }),
                );

              return Panes(h, {
                open: edit === "new" ? edit : list?.id,
                called: edit === "new" ? own.add : (list?.name ?? null),
                isOffered: edit === undefined,
                back: { label: texts.titles.TaskLists, href: all },
                list: () =>
                  Lines(
                    h,
                    texts.titles.TaskLists,
                    Array.map(lists, ({ id, name, projects, tasks, way }) => ({
                      key: id,
                      name,
                      about: own.about(format.count(tasks.length), vocabulary.projectTerms[way]),
                      href: StaffRoute.TaskLists.href({ search: { edit: id } }),
                      isCurrent: id === list?.id,
                      end: h.span.class("faint").children(own.projects(format.count(projects))),
                    })),
                  ),
                entry: edit === "new" ? adding() : list === undefined ? null : changing(list),
              });
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListTaskLists.layer,
      ListProducts.layer,
      ListWorkers.layer,
      AddList.layer,
      EditList.layer,
      RemoveList.layer,
    ]),
  );
