/** What the staff have to do: what they write down themselves, and what wsctl cannot do about domains. */
import { and, eq, notInArray, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { Array, Effect, HashMap, Option, Struct } from "effect";

import { addDays } from "#domain/CalendarDate";
import { reach } from "#domain/DueBy";
import { NotFound, Refused } from "#domain/Errors";
import type { ActivityId, AdminId, TodoId, TodoStepId } from "#domain/Ids";
import { isHandWork } from "#domain/Job";
import { RelatedKind } from "#domain/Matter";
import { oneMore, pageOf } from "#domain/Page";
import { grants } from "#domain/Permission";
import { needsOfHit } from "#domain/Search";
import {
  titleOf,
  type TodoFilter,
  type TodoInput,
  type TodosDone,
  type TodoStepInput,
  type TodoView,
} from "#domain/Todos";

import { Actor, adminId } from "./Actor.ts";
import * as Colleagues from "./Colleagues.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, matching, searchable } from "./database/Search.ts";
import * as Domains from "./Domains.ts";
import * as Givings from "./Givings.ts";
import { said } from "./LeftWork.ts";
import * as Logs from "./Logs.ts";
import { asked, audit, audited, first, known, Office } from "./Operation.ts";
import * as Projects from "./Projects.ts";
import * as Search from "./Search.ts";
import { self } from "./Staff.ts";
import * as Support from "./Support.ts";

const { projects, tickets, todos, todoSteps } = tables;

const nothing = { isNull: true } as const;
const something = { isNotNull: true } as const;

/** What of a to-do says who sees it. */
type Columns = Readonly<Record<"about" | "assigneeId", SQLWrapper>>;

/** Which to-dos someone sees: all but those about what they may not see, unless it is they who have to do it. */
export const seeing = Effect.gen(function* () {
  const { id, permissions } = yield* self;
  const hidden = Array.filter(RelatedKind.literals, (kind) => !grants(permissions, needsOfHit[kind]));
  // Of tickets and projects some see only their own.
  const ofTickets = yield* Support.isSeen;
  const ofProjects = yield* Projects.isSeen;
  return ({ about, assigneeId }: Columns): SQL | undefined => {
    const isVisible = (table: typeof projects | typeof tickets, isSeen: SQL | undefined) =>
      isSeen === undefined
        ? undefined
        : sql`not exists (select from ${table} where ${table.id} = (${about} ->> 'id')::uuid and (${isSeen}) is not true)`;
    const all = and(
      Array.isReadonlyArrayEmpty(hidden) ? undefined : sql`coalesce(${about} ->> '_tag', '') not in ${hidden}`,
      isVisible(tickets, ofTickets),
      isVisible(projects, ofProjects),
    );
    return all === undefined ? undefined : or(all, sql`${assigneeId} = ${id}`);
  };
});

/** Whether something is about the record with this ID. */
const isAbout = (about: SQLWrapper, id: string) => sql`${about} ->> 'id' = ${id}`;

const named = { columns: { id: true, name: true } } as const;

const ofTodo = {
  with: {
    assignee: named,
    author: named,
    steps: { columns: { id: true, title: true, doneAt: true }, orderBy: { position: "asc" } },
  },
} as const;

type Found = typeof todos.$inferSelect & Pick<TodoView, "assignee" | "author" | "steps">;

/** To-dos with what they are about. */
const shown = Effect.fnUntraced(function* (found: ReadonlyArray<Found>) {
  const hits = yield* Search.shownAll(Array.flatMap(found, ({ about }) => Array.fromNullishOr(about)));
  return Array.map(found, ({ about, title, work, ...todo }): TodoView => ({
    ...todo,
    title: titleOf(title, work),
    about: about === null ? null : Option.getOrNull(HashMap.get(hits, about.id)),
    work: isHandWork(work) ? work : null,
  }));
});

/** What has no day comes after all that has one. */
const placeOf = ({ dueOn, id }: Pick<typeof todos, "dueOn" | "id">) => sql`coalesce(${dueOn}, 'infinity'), ${id}`;

/** A part of what is open, with what is due first, or of what was done, with the latest first. */
export const list = Effect.fn("Todos.list")(function* (filter: TodoFilter) {
  const { about, assignee, before, due, search, source, state } = filter;
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { id: me } = yield* self;
  const isSeen = yield* seeing;
  const where = {
    AND: [
      { RAW: (todo: typeof todos) => given(isSeen(todo)) },
      { RAW: (todo: typeof todos) => given(about === undefined ? undefined : isAbout(todo.about, about)) },
      { RAW: (todo: typeof todos) => given(matching(search, searchable.todo(todo))) },
      assignee === undefined
        ? {}
        : assignee === "mine"
          ? { OR: [{ assigneeId: me }, { assigneeId: nothing }] }
          : { assigneeId: assignee === "nobody" ? nothing : assignee },
      due === undefined ? {} : { dueOn: { lte: addDays(today, reach[due]) } },
      source === undefined ? {} : { work: source === "system" ? something : nothing },
    ],
  };
  const isBehind = (todo: typeof todos) =>
    before === undefined
      ? undefined
      : sql`(${placeOf(todo)}) > (select ${placeOf(todos)} from ${todos} where ${eq(todos.id, before)})`;
  const found = yield* read.query.todos.findMany({
    ...ofTodo,
    ...(state === "done"
      ? { where: { ...where, doneAt: something, id: after(before) }, orderBy: { id: "desc" } }
      : {
          where: { AND: [...where.AND, { RAW: (todo: typeof todos) => given(isBehind(todo)) }], doneAt: nothing },
          orderBy: { dueOn: "asc", id: "asc" },
        }),
    limit: oneMore(filter),
  });
  const { entries, next } = pageOf(found, filter);
  return { entries: yield* shown(entries), next };
});

/** A to-do that the one who acts may see. */
const seen = Effect.fnUntraced(function* (id: TodoId) {
  const { read } = yield* Database;
  const isSeen = yield* seeing;
  return yield* asked(read.query.todos.findFirst({ ...ofTodo, where: { id, RAW: (todo) => given(isSeen(todo)) } }));
});

/** Those of some to-dos that the one who acts may see. */
export const seenAmong = Effect.fnUntraced(function* (ids: ReadonlyArray<TodoId>) {
  const { read } = yield* Database;
  const isSeen = yield* seeing;
  const found = yield* read.query.todos.findMany({
    where: { id: { in: [...ids] }, RAW: (todo) => given(isSeen(todo)) },
    columns: { id: true },
  });
  return Array.map(found, Struct.get("id"));
});

export const view = Effect.fn("Todos.view")(function* (id: TodoId) {
  const [found] = yield* shown([yield* seen(id)]);
  return yield* known(Effect.succeed(found));
});

/** What was done with a to-do, the latest first. */
export const log = Effect.fn("Todos.log")(function* (id: TodoId, before?: ActivityId) {
  yield* seen(id);
  return yield* Logs.activities({ about: id, ...(before === undefined ? {} : { before }) });
});

/** Has a to-do consist of these steps. Those that it had already stay as far as they are. */
const keepSteps = Effect.fnUntraced(function* (todoId: TodoId, steps: ReadonlyArray<TodoStepInput>) {
  const writer = yield* Writer;
  const own = eq(todoSteps.todoId, todoId);
  const kept = Array.flatMap(steps, ({ id }) => Array.fromNullishOr(id));
  yield* writer.delete(todoSteps).where(and(own, notInArray(todoSteps.id, kept)));
  yield* Effect.forEach(
    steps,
    ({ id, title }, position) =>
      id === undefined
        ? writer.insert(todoSteps).values({ position, title, todoId })
        : writer
            .update(todoSteps)
            .set({ position, title })
            .where(and(own, eq(todoSteps.id, id))),
    { discard: true },
  );
});

export const add = Effect.fn("Todos.add")(function* ({ steps, ...input }: TodoInput) {
  const writer = yield* Writer;
  const { about, assigneeId, title } = input;
  if (about !== null) yield* Search.see(about);
  if (assigneeId !== null) yield* Colleagues.requireAble(assigneeId, "Todo");
  const authorId = Option.getOrNull(adminId(yield* Actor));
  const { id } = yield* known(
    first(
      writer
        .insert(todos)
        .values({ ...input, authorId })
        .returning({ id: todos.id }),
    ),
  );
  yield* keepSteps(id, steps);
  const entry = yield* audited({ _tag: "TodoAdded", ...said({ about, id, title, work: null }) });
  if (assigneeId !== null) yield* Givings.tell({ to: assigneeId, by: entry }, { _tag: "StaffTodo", todoId: id });
  return id;
});

const hand = Effect.fnUntraced(function* (todo: Found, assigneeId: AdminId | null) {
  const { assignee, id } = todo;
  const writer = yield* Writer;
  const to = assigneeId === null ? null : yield* Colleagues.requireAble(assigneeId, "Todo");
  yield* writer.update(todos).set({ assigneeId }).where(eq(todos.id, id));
  return yield* audited({ _tag: "TodoHanded", ...said(todo), from: assignee?.name ?? null, to: to?.name ?? null });
});

const handOver = Effect.fnUntraced(function* (todo: Found, assigneeId: AdminId | null) {
  const { assignee, doneAt, id } = todo;
  if ((assignee?.id ?? null) === assigneeId) return;
  const entry = yield* hand(todo, assigneeId);
  if (assigneeId !== null && doneAt === null) {
    yield* Givings.tell({ to: assigneeId, by: entry }, { _tag: "StaffTodo", todoId: id });
  }
});

export const change = Effect.fn("Todos.change")(function* (id: TodoId, input: TodoInput) {
  const { about: wanted, assigneeId, dueOn, steps, text, title } = input;
  const writer = yield* Writer;
  const before = yield* seen(id);
  const own = before.work === null ? { title, about: yield* Search.aboutOf(before.about, wanted) } : {};
  const changed = { text, dueOn, ...own };
  yield* writer.update(todos).set(changed).where(eq(todos.id, id));
  yield* keepSteps(id, steps);
  const todo = { ...before, ...changed };
  yield* audit({ _tag: "TodoEdited", ...said(todo) });
  yield* handOver(todo, assigneeId);
});

/** Gives a to-do to an administrator, or to nobody. */
export const give = Effect.fn("Todos.give")(function* (id: TodoId, assigneeId: AdminId | null) {
  yield* handOver(yield* seen(id), assigneeId);
});

/** Gives the to-dos of somebody who has left to another, or to nobody. */
export const passOn = Effect.fn("Todos.passOn")(function* (from: AdminId, to: AdminId | null) {
  const { read } = yield* Database;
  const open = yield* read.query.todos.findMany({ ...ofTodo, where: { assigneeId: from, doneAt: nothing } });
  yield* Effect.forEach(open, (todo) => hand(todo, to), { discard: true });
});

/** Says until when a to-do has to be done. */
export const schedule = Effect.fn("Todos.schedule")(function* (id: TodoId, dueOn: TodoInput["dueOn"]) {
  const writer = yield* Writer;
  const todo = yield* seen(id);
  yield* writer.update(todos).set({ dueOn }).where(eq(todos.id, id));
  yield* audit({ _tag: "TodoEdited", ...said(todo) });
});

/** What wsctl left to the staff ends with its domain, or else nobody would know any more that it is paid for. */
const mayEnd = Effect.fnUntraced(function* ({
  about,
  doneAt,
  work,
}: Pick<typeof todos.$inferSelect, "about" | "doneAt" | "work">) {
  if (!isHandWork(work) || doneAt !== null || about?._tag !== "Domain") return undefined;
  const { read } = yield* Database;
  const domain = yield* read.query.domains.findFirst({ where: { id: about.id } });
  if (domain !== undefined && Domains.isInState(work, domain)) {
    return yield* new Refused({ rule: "todo_ends_with_domain" });
  }
  return undefined;
});

const settleOne = Effect.fnUntraced(function* (id: TodoId, isDone: boolean) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const todo = yield* seen(id);
  if ((todo.doneAt !== null) === isDone) return;
  yield* mayEnd(todo);
  yield* writer
    .update(todos)
    .set({ doneAt: isDone ? now : null })
    .where(eq(todos.id, id));
  yield* audit({ _tag: isDone ? "TodoDone" : "TodoReopened", ...said(todo) });
});

/** Says that some to-dos are done, or are not after all. One that somebody has deleted meanwhile is not missed. */
export const settle = Effect.fn("Todos.settle")(({ isDone, todos: ids }: TodosDone) =>
  Effect.forEach(ids, (id) => Effect.catchTag(settleOne(id, isDone), "NotFound", () => Effect.void), {
    discard: true,
  }),
);

/** Says that a step of a to-do is done, or is not after all. */
export const settleStep = Effect.fn("Todos.settleStep")(function* (id: TodoId, stepId: TodoStepId, isDone: boolean) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const todo = yield* seen(id);
  const step = yield* Effect.fromOption(Array.findFirst(todo.steps, (one) => one.id === stepId)).pipe(
    Effect.mapError(() => new NotFound()),
  );
  if ((step.doneAt !== null) === isDone) return;
  yield* writer
    .update(todoSteps)
    .set({ doneAt: isDone ? now : null })
    .where(eq(todoSteps.id, stepId));
  yield* audit({ _tag: isDone ? "TodoStepDone" : "TodoStepReopened", ...said(todo), step: step.title });
});

export const remove = Effect.fn("Todos.remove")(function* (id: TodoId) {
  const writer = yield* Writer;
  const todo = yield* seen(id);
  yield* mayEnd(todo);
  yield* writer.delete(todos).where(eq(todos.id, id));
  yield* audit({ _tag: "TodoRemoved", ...said(todo) });
});
