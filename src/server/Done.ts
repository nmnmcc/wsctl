/** What the staff have done on a day, and what of it can be taken back. */
import { and, type AnyColumn, notInArray, sql } from "drizzle-orm";
import { Array, Data, Effect, HashMap, Number, Option, Schema, Struct } from "effect";

import type { Activity } from "#domain/Activity";
import { Forbidden, Refused } from "#domain/Errors";
import { EventName } from "#domain/Hooks";
import { ActivityId, type AdminId, type StaffNoteVersionId, type TodoId, type TodoStepId } from "#domain/Ids";
import { LoggedValue } from "#domain/Logged";
import type { ActivityEntry } from "#domain/Logs";
import type { Permission } from "#domain/Permission";
import { type DoneFilter, type DoneList, needsOfHanding, type Reference } from "#domain/Workbench";

import { Database } from "./database/Database.ts";
import { activities } from "./database/schema/index.ts";
import * as Logs from "./Logs.ts";
import * as Notes from "./Notes.ts";
import { Office } from "./Operation.ts";
import * as Search from "./Search.ts";
import * as Sight from "./Sight.ts";
import { permitted } from "./Staff.ts";
import * as Todos from "./Todos.ts";
import * as Workbench from "./Workbench.ts";

/** What somebody does so that they get in, or so that nobody else does. That is no work that is done. */
const ownSignIn: ReadonlyArray<EventName> = [
  "SignedIn",
  "SignInFailed",
  "PersonConfirmed",
  "PasswordChanged",
  "PasswordRemoved",
  "SignInNoticesChosen",
  "TotpEnabled",
  "TotpDisabled",
  "PasskeyAdded",
  "PasskeyRemoved",
  "RecoveryCodesRenewed",
  "RecoveryCodeUsed",
];

const isEvent = Schema.is(EventName);

/** What takes back something that was done. The log knows what was so before. */
type Reversal = Data.TaggedEnum<{
  Reopen: { readonly todoId: TodoId };
  ReopenStep: { readonly todoId: TodoId; readonly stepId: TodoStepId };
  HandBack: { readonly entry: Reference; readonly to: AdminId | null };
  HandStepBack: { readonly todoId: TodoId; readonly stepId: TodoStepId; readonly to: AdminId | null };
  Reword: { readonly versionId: StaffNoteVersionId };
}>;
const Reversal = Data.taggedEnum<Reversal>();

const handBack = (entry: Reference, from: { readonly id: AdminId } | null) =>
  Option.some(Reversal.HandBack({ entry, to: from?.id ?? null }));

const reversalOf = (activity: Activity): Option.Option<Reversal> => {
  if (activity._tag === "TodoDone") return Option.some(Reversal.Reopen({ todoId: activity.todoId }));
  if (activity._tag === "TodoStepDone") {
    return Option.some(Reversal.ReopenStep({ todoId: activity.todoId, stepId: activity.stepId }));
  }
  if (activity._tag === "TodoStepHanded") {
    const { from, stepId, todoId } = activity;
    return Option.some(Reversal.HandStepBack({ todoId, stepId, to: from?.id ?? null }));
  }
  if (activity._tag === "TodoHanded") return handBack({ kind: "Todo", id: activity.todoId }, activity.from);
  if (activity._tag === "WorkAssigned") {
    return handBack({ kind: activity.kind, id: activity.entryId }, activity.from);
  }
  if (activity._tag === "TicketEdited") {
    const [change, ...others] = activity.changes;
    if (change?.field !== "assignee" || Array.isReadonlyArrayNonEmpty(others)) return Option.none();
    const { from } = change;
    return handBack(
      { kind: "Ticket", id: activity.ticketId },
      from !== null && LoggedValue.guards.Colleague(from) ? from : null,
    );
  }
  return activity._tag === "RecordSaved" && activity.versionId !== undefined
    ? Option.some(Reversal.Reword({ versionId: activity.versionId }))
    : Option.none();
};

/** What takes back that something was given to somebody takes the same as to give it. */
const needsOf = (reversal: Option.Option<Reversal>): ReadonlyArray<Permission> => {
  const needed = Option.map(reversal, (one) => (one._tag === "HandBack" ? needsOfHanding[one.entry.kind] : "any"));
  return Array.filter(Option.toArray(needed), (each) => each !== "any");
};

/** After which of these the same thing is not as it was made any more. */
const overtaking: Readonly<Record<Reversal["_tag"], ReadonlyArray<EventName>>> = {
  Reopen: ["TodoDone", "TodoReopened"],
  ReopenStep: ["TodoStepDone", "TodoStepReopened"],
  HandBack: ["WorkAssigned", "TodoHanded", "TicketEdited"],
  HandStepBack: ["TodoStepHanded"],
  // The latest version of a note is known by the note.
  Reword: [],
};

/** By what the log names the thing that something was done with. */
const thingOf = Reversal.$match({
  Reopen: ({ todoId }): string => todoId,
  ReopenStep: ({ stepId }) => stepId,
  HandBack: ({ entry }) => entry.id,
  HandStepBack: ({ stepId }) => stepId,
  Reword: ({ versionId }) => versionId,
});

interface Reversible {
  readonly id: ActivityId;
  readonly reversal: Reversal;
}

const Asked = Schema.Array(Schema.Struct({ id: ActivityId, thing: Schema.String, events: Schema.Array(EventName) }));
const encodeAsked = Schema.encodeEffect(Schema.fromJsonString(Asked));

/** Those after which nobody has done the same thing in another way. */
const latest = Effect.fnUntraced(function* (all: ReadonlyArray<Reversible>) {
  if (Array.isReadonlyArrayEmpty(all)) return [];
  const { read } = yield* Database;
  const asked = yield* Effect.orDie(
    encodeAsked(
      Array.map(all, ({ id, reversal }) => ({ id, thing: thingOf(reversal), events: overtaking[reversal._tag] })),
    ),
  );
  const tag = sql`${activities.activity} ->> '_tag'`;
  const found = yield* read
    .select({ id: sql<ActivityId>`done.id` })
    .from(sql`jsonb_to_recordset(${asked}::jsonb) as done(id uuid, thing text, events jsonb)`)
    .where(
      sql`not exists (select from ${activities} where ${activities.id} > done.id and ${activities.names} ? done.thing
        and done.events ? (${tag})
        and (${tag} <> 'TicketEdited' or ${activities.activity} @> '{"changes": [{"field": "assignee"}]}'))`,
    );
  return Array.filter(all, ({ id }) => Array.some(found, (one) => one.id === id));
});

/** What of some entries of the log the one who asks can still take back. */
const reversible = Effect.fnUntraced(function* (entries: ReadonlyArray<ActivityEntry>) {
  const may = yield* permitted;
  const all = yield* latest(
    Array.flatMap(entries, ({ activity, actor, id }) =>
      actor === "admin"
        ? Option.toArray(
            Option.map(
              Option.filter(reversalOf(activity), (reversal) => Array.every(needsOf(Option.some(reversal)), may)),
              (reversal): Reversible => ({ id, reversal }),
            ),
          )
        : [],
    ),
  );
  const reversals = Array.map(all, Struct.get("reversal"));
  const given = Array.flatMap(reversals, (one) => (one._tag === "HandBack" ? [one.entry] : []));
  const todos = yield* Todos.seenAmong(Array.flatMap(reversals, (one) => ("todoId" in one ? [one.todoId] : [])));
  const notes = yield* Notes.replacedBy(
    Array.flatMap(reversals, (one) => (one._tag === "Reword" ? [one.versionId] : [])),
  );
  // A ticket is somebody's also while nobody waits for an answer.
  const tickets = yield* Search.shown(
    "Ticket",
    Array.flatMap(given, ({ id, kind }) => (kind === "Ticket" ? [id] : [])),
  );
  const waiting = yield* Workbench.waitingAmong(Array.filter(given, ({ kind }) => kind !== "Ticket"));
  return Array.filter(all, ({ reversal }) =>
    Reversal.$match(reversal, {
      Reopen: ({ todoId }) => Array.contains(todos, todoId),
      ReopenStep: ({ todoId }) => Array.contains(todos, todoId),
      HandStepBack: ({ todoId }) => Array.contains(todos, todoId),
      HandBack: ({ entry }) => HashMap.has(tickets, entry.id) || Array.contains(waiting, entry.id),
      Reword: ({ versionId }) => Array.some(notes, (note) => note.versionId === versionId && note.before !== null),
    }),
  );
});

/** What the one who asks sees of what was done. */
const told = Effect.map(
  Sight.ofDeeds,
  (isSeen) => (activity: AnyColumn) => and(isSeen(activity), notInArray(sql`${activity} ->> '_tag'`, [...ownSignIn])),
);

/** By which staff, and on which day. */
const askedOf = Effect.fnUntraced(function* ({ day, ...asked }: Pick<DoneFilter, "adminId" | "day" | "search">) {
  const { today } = yield* Office;
  return { ...asked, actor: "admin", from: day ?? today, until: day ?? today } as const;
});

/** What the staff did on a day, the latest first, of what the one who asks may see. */
export const list = Effect.fn("Done.list")(function* ({ before, event, ...asked }: DoneFilter) {
  const filter = yield* askedOf(asked);
  const isTold = yield* told;
  const { entries, isLast } = yield* Logs.activities(
    {
      ...filter,
      ...(event === undefined ? {} : { event }),
      ...(before === undefined ? {} : { before: ActivityId.make(before) }),
    },
    isTold,
  );
  const ids = Array.map(yield* reversible(entries), Struct.get("id"));
  return {
    entries: Array.map(entries, (entry) => ({ ...entry, canUndo: Array.contains(ids, entry.id) })),
    isLast,
    events: Array.flatMap(yield* Logs.events(filter, isTold), ({ count, event: each }) =>
      isEvent(each) ? [{ event: each, count }] : [],
    ),
  } satisfies DoneList;
});

/** How much the staff have done today. */
export const count = Effect.gen(function* () {
  const events = yield* Logs.events(yield* askedOf({}), yield* told);
  return Number.sumAll(Array.map(events, Struct.get("count")));
}).pipe(Effect.withSpan("Done.count"));

/** Takes back something that somebody did, so that all is as it was before, as long as nothing newer came of it. */
export const undo = Effect.fn("Done.undo")(function* (id: ActivityId) {
  const { entry } = yield* Logs.activityOf(id, yield* told);
  const may = yield* permitted;
  const lacking = Array.filter(needsOf(reversalOf(entry.activity)), (needed) => !may(needed));
  if (Array.isReadonlyArrayNonEmpty(lacking)) return yield* new Forbidden({ why: "permission", needs: lacking });
  const [found] = yield* reversible([entry]);
  if (found === undefined) return yield* new Refused({ rule: "undo_overtaken" });
  return yield* Reversal.$match(found.reversal, {
    Reopen: ({ todoId }) => Todos.settle({ isDone: false, todos: [todoId] }),
    ReopenStep: ({ stepId, todoId }) => Todos.settleStep(todoId, stepId, false),
    HandBack: ({ entry: given, to }) => Workbench.hand(given, to),
    HandStepBack: ({ stepId, to, todoId }) => Todos.giveStep(todoId, stepId, to),
    Reword: Effect.fnUntraced(function* ({ versionId }) {
      const [note] = yield* Notes.replacedBy([versionId]);
      if (note !== undefined && note.before !== null) yield* Notes.write(note.id, note.before);
    }),
  });
});
