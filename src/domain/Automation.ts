/** What wsctl does with a ticket by itself, by a rule or once because somebody has planned it. */
import { Array, Equal, Schema, Struct } from "effect";

import { AdminId, CannedReplyId, DepartmentId, FieldId, TicketPlanId } from "./Ids.ts";
import { expects, type Shape } from "./Problem.ts";
import { Notes, Tags } from "./Text.ts";
import { PlanConditions } from "./TicketConditions.ts";
import { TicketStatusId } from "./TicketStatus.ts";
import { Trouble } from "./Trouble.ts";
import { PlanState, Priority } from "./Vocabulary.ts";

/**
 * A custom field of the department that the ticket is in then, and the value
 * that it gets. It is checked by the rules of the field when it is planned and
 * again when it is done. Passwords are not set in this way, as what is planned
 * is not sealed.
 */
export const FieldSetting = Schema.Struct({ fieldId: FieldId, value: Schema.Union([Schema.String, Schema.Boolean]) });
export type FieldSetting = typeof FieldSetting.Type;

/** To whom a ticket is given. In turn and by load, it is somebody of its department, unless somebody takes care of it already. */
export const Assignment = Schema.TaggedUnion({
  Person: { adminId: AdminId },
  /** Whoever has waited longest for one. */
  InTurn: {},
  /** Whoever takes care of the fewest that are not done. */
  FewestOpen: {},
});
export type Assignment = typeof Assignment.Type;

/** What happens to a ticket. What is null or empty stays as it is. */
export const TicketAction = Schema.Struct({
  departmentId: Schema.NullOr(DepartmentId),
  status: Schema.NullOr(TicketStatusId),
  priority: Schema.NullOr(Priority),
  assignment: Schema.NullOr(Assignment),
  /** Words by which it is found again, besides those that it has. */
  tags: Tags,
  /** Whether it stands at the top of the list. */
  pinned: Schema.NullOr(Schema.Boolean),
  /** What only staff see. */
  note: Notes,
  /** The canned reply that the side that asked is told, in their language, as it reads then. */
  cannedId: Schema.NullOr(CannedReplyId),
  /** What they are told as well, or else. It can have placeholders. */
  answer: Notes,
  field: Schema.NullOr(FieldSetting),
});
export type TicketAction = typeof TicketAction.Type;

export const noAction: TicketAction = {
  departmentId: null,
  status: null,
  priority: null,
  assignment: null,
  tags: [],
  pinned: null,
  note: "",
  cannedId: null,
  answer: "",
  field: null,
};

export const doesSomething = (action: TicketAction): boolean =>
  Array.some(Struct.keys(noAction), (part) => !Equal.equals(action[part], noAction[part]));

/** Who gets a mail about what a rule or a plan has done with a ticket. */
export const TicketTelling = Schema.Struct({
  adminIds: Schema.Array(AdminId).check(Schema.isUnique()),
  /** Whoever takes care of the ticket then, or its department if nobody does. */
  assignee: Schema.Boolean,
  /** All who work for the department that the ticket is in then. */
  department: Schema.Boolean,
});
export type TicketTelling = typeof TicketTelling.Type;

export const noTelling: TicketTelling = { adminIds: [], assignee: false, department: false };

export const tellsSomebody = ({ adminIds, assignee, department }: typeof TicketTelling.Encoded): boolean =>
  assignee || department || Array.isReadonlyArrayNonEmpty(adminIds);

/** Who of them is told by name, and whether the department is, as somebody takes care of the ticket or nobody does. */
export const toldOf = ({ adminIds, assignee, department }: TicketTelling, assigneeId: AdminId | null) => ({
  adminIds: assignee && assigneeId !== null ? Array.union(adminIds, [assigneeId]) : adminIds,
  department: department || (assignee && assigneeId === null),
});

const shape: Shape = "some_action";

/** A rule or a plan does something, or tells somebody. */
export const effective = Schema.makeFilter(
  ({ does, tells }: { readonly does: TicketAction; readonly tells: TicketTelling }) =>
    doesSomething(does) || tellsSomebody(tells) || { path: ["does", "status"], issue: expects(shape).expected },
  expects(shape),
);

/** What is done once with one ticket. */
export const TicketPlanInput = Schema.Struct({
  dueAt: Schema.DateTimeUtc,
  /** Whether it waits for the next day on which staff work, if they do not on the day on which it is due. */
  skipsRestDays: Schema.Boolean,
  /** If the ticket is not like this when it is due, nothing is done. */
  conditions: PlanConditions,
  does: TicketAction,
  tells: TicketTelling,
}).check(effective);
export type TicketPlanInput = typeof TicketPlanInput.Type;

export const TicketPlanView = Schema.Struct({
  id: TicketPlanId,
  dueAt: Schema.DateTimeUtc,
  conditions: PlanConditions,
  does: TicketAction,
  tells: TicketTelling,
  state: PlanState,
  /** Why it has not worked so far, or never did. */
  trouble: Schema.NullOr(Trouble),
  /** Who has planned it. */
  planner: Schema.NullOr(Schema.String),
});
export type TicketPlanView = typeof TicketPlanView.Type;
