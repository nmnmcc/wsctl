/**
 * Who has a ticket open, and what they have begun to write there. Each window in which somebody writes has a draft of its
 * own, and nobody else changes that. So what comes from another window or device never takes the place of anything, and
 * the numbers alone say which state of one is the last, in whatever order they arrive.
 */
import { Array, Duration, pipe, Schema, String } from "effect";

import { Rule } from "./Errors.ts";
import { AdminId, DraftId, TicketId } from "./Ids.ts";
import { Notes } from "./Text.ts";
import { TicketStatusId } from "./TicketStatus.ts";

/** How long someone counts as being there, or as writing, after they were last heard of. */
export const presence = Duration.minutes(2);

/** What someone has begun to write in a ticket and not sent yet. */
export const DraftInput = Schema.Struct({
  message: Notes,
  /** Whether it is to be a note that only staff see. */
  internal: Schema.Boolean,
  /** The note that goes to colleagues along with an answer. */
  note: Notes,
});
export type DraftInput = typeof DraftInput.Type;

/** Nothing written. */
export const blankDraft: DraftInput = { message: "", internal: false, note: "" };

const isWritten = (text: string) => String.isNonEmpty(String.trim(text));

/** Whether there is nothing in it that anybody could read. */
export const isBlank = ({ message, note }: DraftInput): boolean => !isWritten(message) && !isWritten(note);

const joined = (...texts: ReadonlyArray<string>) => Array.join(Array.filter(texts, isWritten), "\n\n");

/** One draft above another. What was meant for staff alone never becomes a part of an answer in this way. */
export const above = (first: DraftInput, second: DraftInput): DraftInput => ({
  message: joined(first.message, second.message),
  internal: isBlank(first) ? second.internal : first.internal || (second.internal && !isBlank(second)),
  note: joined(first.note, second.note),
});

/** What stands in several drafts together, the first one at the top. */
export const allOf = (drafts: ReadonlyArray<DraftInput>): DraftInput => Array.reduce(drafts, blankDraft, above);

/** A state of a draft. Every change of it has a higher number than the one before. */
export const DraftState = Schema.Struct({
  id: DraftId,
  number: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2 ** 31 - 1 })),
});
export type DraftState = typeof DraftState.Type;

/** The drafts that have a text of which these states have nothing, each once and as it was last. */
export const without = <Draft extends DraftInput & DraftState>(
  drafts: ReadonlyArray<Draft>,
  states: ReadonlyArray<DraftState>,
): ReadonlyArray<Draft> =>
  pipe(
    Array.filter(
      drafts,
      (draft) =>
        !isBlank(draft) &&
        !Array.some(states, ({ id, number }) => id === draft.id && number >= draft.number) &&
        !Array.some(drafts, ({ id, number }) => id === draft.id && number > draft.number),
    ),
    Array.dedupeWith((one, other) => one.id === other.id),
  );

/** What is saved of a draft. */
export const DraftSave = Schema.Struct({
  ...DraftInput.fields,
  /** Higher than that of what was saved before. An older text that arrives later is not kept. */
  number: DraftState.fields.number,
  /**
   * The drafts of the same writer whose text is a part of this one by now, in the state in which it was taken in. They
   * have nothing in them any more then, unless somebody has gone on with them since.
   */
  takesIn: Schema.Array(DraftState).check(Schema.isMaxLength(100)),
});
export type DraftSave = typeof DraftSave.Type;

/** How long an answer waits before it is sent, so that whoever has written it can take it back. */
export const sendsAfter = Duration.seconds(30);

/** An answer that is on its way. */
export const Sending = Schema.Struct({
  ...DraftInput.fields,
  files: Schema.Int,
  sendsAt: Schema.DateTimeUtc,
  /** The status that the ticket gets with it, or null if it keeps the one that it has. */
  status: Schema.NullOr(TicketStatusId),
  /** Who takes care of the ticket from then on. */
  assigneeId: Schema.NullOr(AdminId),
});
export type Sending = typeof Sending.Type;

/** Why an answer that waited was not sent. */
export const Unsent = Schema.Struct({
  rule: Rule,
  /** When it was to be sent. What others have written since then is what its writer has not read. */
  since: Schema.DateTimeUtc,
});
export type Unsent = typeof Unsent.Type;

export const DraftView = Schema.Struct({
  ...DraftState.fields,
  ...DraftInput.fields,
  changedAt: Schema.DateTimeUtc,
  /** If it was sent already and came back. */
  unsent: Schema.NullOr(Unsent),
});
export type DraftView = typeof DraftView.Type;

/** What was begun in a ticket, by the one who asks and by their colleagues. */
export const Drafts = Schema.Struct({
  /** Those of the one who asks, the first one first. There are several if they have written in several windows. */
  own: Schema.Array(DraftView),
  /** What the one who asks has sent and can still take back. */
  sending: Schema.NullOr(Sending),
  others: Schema.Array(
    Schema.Struct({ ...DraftInput.fields, id: AdminId, name: Schema.String, changedAt: Schema.DateTimeUtc }),
  ),
});
export type Drafts = typeof Drafts.Type;

/** A colleague who has the ticket open. */
export const Present = Schema.Struct({
  id: AdminId,
  name: Schema.String,
  since: Schema.DateTimeUtc,
  /** What they are writing, unless they have stopped for a while. */
  writes: Schema.NullOr(Schema.Struct({ internal: Schema.Boolean, since: Schema.DateTimeUtc })),
});
export type Present = typeof Present.Type;

/** The colleagues who have tickets open, for a list of tickets. */
export const PresentInTicket = Schema.Struct({ ticketId: TicketId, present: Schema.Array(Present) });
export type PresentInTicket = typeof PresentInTicket.Type;

/** Whose draft someone goes on with. */
export const DraftOwner = Schema.Struct({ adminId: AdminId });
