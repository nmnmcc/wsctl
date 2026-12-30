/** What the staff have to do. */
import { Schema, Struct } from "effect";

import { orAllBut } from "./AllBut.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { DueBy } from "./DueBy.ts";
import { AdminId, TodoId, TodoStepId } from "./Ids.ts";
import { DomainLeft, HandWork, LeftTitle, type LeftWork } from "./Job.ts";
import { RecordId, Related } from "./Matter.ts";
import { inParts } from "./Page.ts";
import { Hit } from "./Search.ts";
import { some } from "./Several.ts";
import { Colleague } from "./Support.ts";
import { HostName, Line, Notes, OptionalLine } from "./Text.ts";
import { WhoseWork } from "./WhoseWork.ts";

/** One of the things that a to-do consists of. One that is new has no ID yet. */
export const TodoStepInput = Schema.Struct({
  id: Schema.optionalKey(TodoStepId),
  title: Line,
  /** Who does this one. Nobody means whoever does the rest. */
  assigneeId: Schema.NullOr(AdminId),
});
export type TodoStepInput = typeof TodoStepInput.Type;

/** What is to be done: as somebody wrote it down, or what wsctl left to the staff. */
export const TodoTitle = Schema.Union([Line, LeftTitle]);
export type TodoTitle = typeof TodoTitle.Type;

const isOfDomain = Schema.is(DomainLeft);

/** The same from how it is kept: what wsctl left to the staff is known by the name of its domain or service. */
export const titleOf = (title: string, work: LeftWork | null): TodoTitle => {
  if (work === null) return title;
  return isOfDomain(work) ? { work, domain: HostName.make(title) } : { work, service: title };
};

export const TodoInput = Schema.Struct({
  /** What is to be done. What wsctl left to the staff keeps what it is called. */
  title: Line,
  text: Notes,
  dueOn: Schema.NullOr(CalendarDate),
  /** Who does it. Everyone looks after what is given to nobody. */
  assigneeId: Schema.NullOr(AdminId),
  /**
   * The record that it is about. What wsctl wrote down itself stays about its record, and somebody who may not see the
   * record that is there cannot take it away.
   */
  about: Schema.NullOr(Related),
  /** All of its steps, in their order. */
  steps: Schema.Array(TodoStepInput).check(Schema.isMaxLength(100)),
});
export type TodoInput = typeof TodoInput.Type;

/** Whether some to-dos are done, which is the same for all of them. */
export const TodosDone = Schema.Struct({ todos: some(TodoId), isDone: Schema.Boolean });
export type TodosDone = typeof TodosDone.Type;

export const StepDone = Schema.Struct({ isDone: Schema.Boolean });

export const TodoStep = Schema.Struct({
  id: TodoStepId,
  title: Line,
  /** Who does this one, if not whoever does the rest. */
  assignee: Schema.NullOr(Colleague),
  doneAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type TodoStep = typeof TodoStep.Type;

export const TodoView = Schema.Struct({
  ...Struct.omit(TodoInput.fields, ["about", "assigneeId", "steps", "title"]),
  id: TodoId,
  title: TodoTitle,
  assignee: Schema.NullOr(Colleague),
  /** What it is about, as far as the one who asks may see that. */
  about: Schema.NullOr(Hit),
  /**
   * What wsctl left to the staff about a domain, because no registrar does it. Such a to-do is done once the domain is
   * recorded as done, and not before.
   */
  work: Schema.NullOr(HandWork),
  /** Who wrote it down, if that was somebody who is still there. */
  author: Schema.NullOr(Colleague),
  steps: Schema.Array(TodoStep),
  /** When it was done, if it is. */
  doneAt: Schema.NullOr(Schema.DateTimeUtc),
  createdAt: Schema.DateTimeUtc,
});
export type TodoView = typeof TodoView.Type;

export const TodoFilter = Schema.Struct({
  /** Each of these words has to be in it. */
  search: Schema.optionalKey(OptionalLine),
  /** Without this, everything that is not done. */
  state: Schema.optionalKey(Schema.Literal("done")),
  /** What somebody has to do, or at least a step of it. */
  assignee: Schema.optionalKey(WhoseWork),
  due: Schema.optionalKey(orAllBut(DueBy)),
  /** Only what wsctl wrote down itself, or only what a colleague did. */
  source: Schema.optionalKey(orAllBut(Schema.Literals(["system", "staff"]))),
  /** Only what is about the record with this ID. */
  about: Schema.optionalKey(RecordId),
  ...inParts(TodoId),
});
export type TodoFilter = typeof TodoFilter.Type;
