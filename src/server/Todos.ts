/** What the staff have to do: what they write down themselves, and what wsctl cannot do about domains. */
import { and, eq, inArray, isNotNull, isNull, lte, notInArray, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { Array, Effect, HashMap, Option, Predicate, Struct } from "effect";

import { addDays } from "#domain/CalendarDate";
import { reach } from "#domain/DueBy";
import { NotFound, Refused } from "#domain/Errors";
import type { ActivityId, AdminId, TodoId, TodoStepId } from "#domain/Ids";
import { DomainLeft, isHandWork } from "#domain/Job";
import { RelatedKind } from "#domain/Matter";
import { oneMore, pageOf } from "#domain/Page";
import { grants } from "#domain/Permission";
import { needsOfHit } from "#domain/Search";
import type { Colleague } from "#domain/Support";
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
import { narrowed } from "./database/Narrowed.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, matching, searchable } from "./database/Search.ts";
import * as Described from "./Described.ts";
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
type Columns = Readonly<Record<"about" | "assigneeId" | "id", SQLWrapper>>;

/** Whether a step of a to-do is somebody's. */
const hasStep = (todoId: SQLWrapper, who: AdminId, which?: SQL) =>
  sql`exists (select from ${todoSteps} where ${and(sql`${todoSteps.todoId} = ${todoId}`, eq(todoSteps.assigneeId, who), which)})`;

/** Whether somebody still has to do a step of it, whoever does the rest. */
export const isPartOf = (todoId: SQLWrapper, who: AdminId) => hasStep(todoId, who, isNull(todoSteps.doneAt));

/** The first step that somebody still has to do of what is not theirs as a whole. */
export const stepFor = ({ assigneeId, id }: Omit<Columns, "about">, who: AdminId) =>
  sql`case when ${assigneeId} is distinct from ${who} then (select ${todoSteps.title} from ${todoSteps}
    where ${and(sql`${todoSteps.todoId} = ${id}`, eq(todoSteps.assigneeId, who), isNull(todoSteps.doneAt))}
    order by ${todoSteps.position} limit 1) end`;

/** What `titleOf` says of it, for what is read as a whole. */
export const titleIn = ({ title, work }: Pick<typeof todos, "title" | "work">) =>
  sql`case when ${work} is null then to_jsonb(${title}) else jsonb_build_object('work', ${work},
    case when ${inArray(work, DomainLeft.literals)} then 'domain' else 'service' end, ${title}) end`;

/** Whether somebody has it, or something that is left of it. */
export const isOf = ({ assigneeId, id }: Omit<Columns, "about">, who: AdminId) =>
  or(sql`${assigneeId} = ${who}`, isPartOf(id, who));

/** Which to-dos someone sees: all but those about what they may not see, unless it is they who have to do it. */
export const seeing = Effect.gen(function* () {
  const { id: me, permissions } = yield* self;
  const hidden = Array.filter(RelatedKind.literals, (kind) => !grants(permissions, needsOfHit[kind]));
  // Of tickets and projects some see only their own.
  const ofTickets = yield* Support.isSeen;
  const ofProjects = yield* Projects.isSeen;
  return ({ about, assigneeId, id }: Columns): SQL | undefined => {
    const isVisible = (table: typeof projects | typeof tickets, isSeen: SQL | undefined) =>
      isSeen === undefined
        ? undefined
        : sql`not exists (select from ${table} where ${table.id} = (${about} ->> 'id')::uuid and (${isSeen}) is not true)`;
    const all = and(
      Array.isReadonlyArrayEmpty(hidden) ? undefined : sql`coalesce(${about} ->> '_tag', '') not in ${hidden}`,
      isVisible(tickets, ofTickets),
      isVisible(projects, ofProjects),
    );
    return all === undefined ? undefined : or(all, sql`${assigneeId} = ${me}`, hasStep(id, me));
  };
});

/** Whether something is about the record with this ID. */
const isAbout = (about: SQLWrapper, id: string) => sql`${about} ->> 'id' = ${id}`;

const named = { columns: { id: true, name: true } } as const;

const ofTodo = {
  with: {
    assignee: named,
    author: named,
    steps: {
      columns: { id: true, title: true, doneAt: true },
      with: { assignee: named },
      orderBy: { position: "asc" },
    },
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

/** Which to-dos somebody asks for, of those that they see. */
const askedFor = Effect.fnUntraced(function* (filter: Omit<TodoFilter, "before">) {
  const { about, assignee, due, search, source, state } = filter;
  const { today } = yield* Office;
  const { id: me } = yield* self;
  const isSeen = yield* seeing;
  return {
    doneAt: state === "done" ? something : nothing,
    AND: [
      { RAW: (todo: typeof todos) => given(isSeen(todo)) },
      { RAW: (todo: typeof todos) => given(about === undefined ? undefined : isAbout(todo.about, about)) },
      { RAW: (todo: typeof todos) => given(matching(search, searchable.todo(todo))) },
      {
        RAW: (todo: typeof todos) =>
          given(
            and(
              narrowed(assignee, (one) =>
                one === "nobody"
                  ? isNull(todo.assigneeId)
                  : one === "mine"
                    ? or(isNull(todo.assigneeId), isOf(todo, me))
                    : isOf(todo, one),
              ),
              narrowed(due, (one) => lte(todo.dueOn, addDays(today, reach[one]))),
              narrowed(source, (one) => (one === "system" ? isNotNull(todo.work) : isNull(todo.work))),
            ),
          ),
      },
    ],
  };
});

/** A part of what is open, with what is due first, or of what was done, with the latest first. */
export const list = Effect.fn("Todos.list")(function* ({ before, ...filter }: TodoFilter) {
  const { read } = yield* Database;
  const where = yield* askedFor(filter);
  const isBehind = (todo: typeof todos) =>
    before === undefined
      ? undefined
      : sql`(${placeOf(todo)}) > (select ${placeOf(todos)} from ${todos} where ${eq(todos.id, before)})`;
  const found = yield* read.query.todos.findMany({
    ...ofTodo,
    ...(filter.state === "done"
      ? { where: { ...where, id: after(before) }, orderBy: { id: "desc" } }
      : {
          where: { ...where, AND: [...where.AND, { RAW: (todo: typeof todos) => given(isBehind(todo)) }] },
          orderBy: { dueOn: "asc", id: "asc" },
        }),
    limit: oneMore(filter),
  });
  const { entries, next } = pageOf(found, filter);
  return { entries: yield* shown(entries), next };
});

/** Those that were written down last. */
export const newest = Effect.fn("Todos.newest")(function* (filter: Omit<TodoFilter, "before">, limit: number) {
  const { read } = yield* Database;
  const where = yield* askedFor(filter);
  return yield* read.query.todos.findMany({
    where,
    columns: { id: true, title: true },
    orderBy: { id: "desc" },
    limit,
  });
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

/** A step that somebody else does from now on. */
interface Handed {
  readonly step: Pick<Found["steps"][number], "doneAt" | "id" | "title">;
  readonly from: Colleague | null;
  readonly to: Colleague | null;
}

/** Has a to-do consist of these steps, and tells which of them are somebody else's now. */
const keepSteps = Effect.fnUntraced(function* (
  todoId: TodoId,
  steps: ReadonlyArray<TodoStepInput>,
  former: Found["steps"] = [],
) {
  const writer = yield* Writer;
  const kept = Array.flatMap(steps, ({ id }) => Array.fromNullishOr(id));
  yield* writer.delete(todoSteps).where(and(eq(todoSteps.todoId, todoId), notInArray(todoSteps.id, kept)));
  const handed = yield* Effect.forEach(
    steps,
    Effect.fnUntraced(function* ({ assigneeId, id, title }, position) {
      const before = Array.findFirst(former, (step) => step.id === id);
      // One that somebody has deleted meanwhile is not missed.
      if (id !== undefined && Option.isNone(before)) return [];
      const from = Option.getOrNull(Option.map(before, Struct.get("assignee")));
      const isSame = (from?.id ?? null) === assigneeId;
      const to = isSame ? from : assigneeId === null ? null : yield* Colleagues.requireAble(assigneeId, "Todo");
      const values = { assigneeId, position, title };
      const written = yield* known(
        first(
          id === undefined
            ? writer
                .insert(todoSteps)
                .values({ ...values, todoId })
                .returning()
            : writer.update(todoSteps).set(values).where(eq(todoSteps.id, id)).returning(),
        ),
      );
      return isSame ? [] : [{ step: written, from, to }];
    }),
  );
  return Array.flatten(handed);
});

/** Tells everybody once what they have to do from now on. */
const tell = (id: TodoId, by: ActivityId, whom: ReadonlyArray<AdminId | null>) =>
  Effect.forEach(
    Array.dedupe(Array.filter(whom, Predicate.isNotNull)),
    (to) => Givings.tell({ to, by }, { _tag: "StaffTodo", todoId: id }),
    { discard: true },
  );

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
  yield* tell(id, entry, [assigneeId, ...Array.map(steps, Struct.get("assigneeId"))]);
  return id;
});

const hand = Effect.fnUntraced(function* (todo: Found, assigneeId: AdminId | null) {
  const { assignee, id } = todo;
  const writer = yield* Writer;
  const to = assigneeId === null ? null : yield* Colleagues.requireAble(assigneeId, "Todo");
  yield* writer.update(todos).set({ assigneeId }).where(eq(todos.id, id));
  return yield* audited({
    _tag: "TodoHanded",
    ...said(todo),
    from: Described.colleague(assignee),
    to: Described.colleague(to),
  });
});

const handOver = Effect.fnUntraced(function* (todo: Found, assigneeId: AdminId | null) {
  const { assignee, doneAt, id } = todo;
  if ((assignee?.id ?? null) === assigneeId) return;
  const entry = yield* hand(todo, assigneeId);
  if (doneAt === null) yield* tell(id, entry, [assigneeId]);
});

/** Logs that a step is somebody else's now. */
const sayHanded = (todo: Found, { from, step, to }: Handed) =>
  audited({
    _tag: "TodoStepHanded",
    ...said(todo),
    stepId: step.id,
    step: step.title,
    from: Described.colleague(from),
    to: Described.colleague(to),
  });

export const change = Effect.fn("Todos.change")(function* (id: TodoId, input: TodoInput) {
  const { about: wanted, assigneeId, dueOn, steps, text, title } = input;
  const writer = yield* Writer;
  const before = yield* seen(id);
  const own = before.work === null ? { title, about: yield* Search.aboutOf(before.about, wanted) } : {};
  const changed = { text, dueOn, ...own };
  yield* writer.update(todos).set(changed).where(eq(todos.id, id));
  const handed = yield* keepSteps(id, steps, before.steps);
  const todo = { ...before, ...changed };
  yield* audit({ _tag: "TodoEdited", ...said(todo) });
  yield* handOver(todo, assigneeId);
  const entries = yield* Effect.forEach(handed, (one) => Effect.map(sayHanded(todo, one), (by) => ({ ...one, by })));
  if (todo.doneAt !== null) return;
  // Whoever has all of it knows, and whoever gets several steps is told by the first.
  const news = Array.filter(entries, ({ step, to }) => step.doneAt === null && to !== null && to.id !== assigneeId);
  yield* Effect.forEach(
    Array.dedupeWith(news, (one, other) => one.to?.id === other.to?.id),
    ({ by, to }) => tell(id, by, [to?.id ?? null]),
    { discard: true },
  );
});

/** Gives a to-do to an administrator, or to nobody. */
export const give = Effect.fn("Todos.give")(function* (id: TodoId, assigneeId: AdminId | null) {
  yield* handOver(yield* seen(id), assigneeId);
});

const handStep = Effect.fnUntraced(function* (todo: Found, step: Found["steps"][number], assigneeId: AdminId | null) {
  const writer = yield* Writer;
  const to = assigneeId === null ? null : yield* Colleagues.requireAble(assigneeId, "Todo");
  yield* writer.update(todoSteps).set({ assigneeId }).where(eq(todoSteps.id, step.id));
  return yield* sayHanded(todo, { from: step.assignee, step, to });
});

const stepOf = ({ steps }: Found, id: TodoStepId) =>
  Effect.fromOption(Array.findFirst(steps, (one) => one.id === id)).pipe(Effect.mapError(() => new NotFound()));

/** Gives a step of a to-do to an administrator, or to whoever does the rest. */
export const giveStep = Effect.fn("Todos.giveStep")(function* (
  id: TodoId,
  stepId: TodoStepId,
  assigneeId: AdminId | null,
) {
  const todo = yield* seen(id);
  const step = yield* stepOf(todo, stepId);
  if ((step.assignee?.id ?? null) === assigneeId) return;
  const entry = yield* handStep(todo, step, assigneeId);
  if (todo.doneAt === null && step.doneAt === null) yield* tell(id, entry, [assigneeId]);
});

/** Gives what somebody who has left had to do to another. Without one, the steps are left to whoever does the rest. */
export const passOn = Effect.fn("Todos.passOn")(function* (from: AdminId, to: AdminId | null) {
  const { read } = yield* Database;
  const open = yield* read.query.todos.findMany({
    ...ofTodo,
    where: { doneAt: nothing, RAW: (todo) => given(isOf(todo, from)) },
  });
  yield* Effect.forEach(
    open,
    Effect.fnUntraced(function* (todo) {
      if (todo.assignee?.id === from) yield* hand(todo, to);
      const theirs = Array.filter(todo.steps, ({ assignee, doneAt }) => assignee?.id === from && doneAt === null);
      yield* Effect.forEach(theirs, (step) => handStep(todo, step, to), { discard: true });
    }),
    { discard: true },
  );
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
  const step = yield* stepOf(todo, stepId);
  if ((step.doneAt !== null) === isDone) return;
  yield* writer
    .update(todoSteps)
    .set({ doneAt: isDone ? now : null })
    .where(eq(todoSteps.id, stepId));
  yield* audit({ _tag: isDone ? "TodoStepDone" : "TodoStepReopened", ...said(todo), stepId, step: step.title });
});

export const remove = Effect.fn("Todos.remove")(function* (id: TodoId) {
  const writer = yield* Writer;
  const todo = yield* seen(id);
  yield* mayEnd(todo);
  yield* writer.delete(todos).where(eq(todos.id, id));
  yield* audit({ _tag: "TodoRemoved", ...said(todo) });
});
