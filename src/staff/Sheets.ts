/**
 * What staff write in tickets, for as long as the window is open, whatever page they are on. Whoever opens a ticket and
 * writes there gets a sheet, and nobody else writes on it. Every change counts one more and is kept on this device at once
 * (`Pad.ts`). It is saved after a moment, and at the latest when they turn away. Nothing waits for an answer before it is
 * sent, as the server knows by the numbers what is older.
 */
import { Array, Duration, Effect, Equal, Layer, Option, Predicate, Record, Schema, Stream, Struct } from "effect";
import { SecureRandom } from "effect/crypto";
import { FetchHttpClient } from "effect/http";
import { HttpApiClientError } from "effect/http-api";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { HtmlSubscription } from "effect/ui/html";

import { Failure, isDenial } from "#components/Failure";
import type { Holding } from "#components/Unsaved";
import { DraftInput, DraftState, DraftView, isBlank } from "#domain/Drafts";
import { AdminId, DraftId, TicketId } from "#domain/Ids";

import { StaffQuestions } from "./Client.ts";
import { isPassing } from "./Outbox.ts";
import { Pad, Sheet } from "./Pad.ts";

const theirs = { owner: AdminId, sheet: Sheet };

/** Has this device keep what was written until the server has it, and says whether it does. */
class Put extends Command.Service<Put>()("staff/PutDraft", { args: theirs, success: Schema.Boolean }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Pad,
      ({ put }) =>
        ({ owner, sheet }) =>
          put(owner, sheet),
    ),
  );
}
/** Finds what this device has from windows that were closed before the server had it. */
class Find extends Command.Service<Find>()("staff/FindDrafts", {
  args: { owner: AdminId },
  success: Schema.Array(Sheet),
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Pad,
      ({ found }) =>
        ({ owner }) =>
          found(owner),
    ),
  );
}

/** Takes out what the server has with an answer. */
class Drop extends Command.Service<Drop>()("staff/DropDraft", { args: { owner: AdminId, state: DraftState } }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Pad,
      ({ drop }) =>
        ({ owner, state }) =>
          drop(owner, state),
    ),
  );
}

/** Whoever waits longer is as good as without a connection. */
const patience = Duration.seconds(30);
/** A browser takes 64 KiB at most of what goes on after a page, for all of it together. */
const mostAfterwards = 48 * 1024;
const fitsAfterwards = ({ message, note }: DraftInput) =>
  // A character takes three bytes at most, or two with the mark that JSON sets before some.
  (message.length + note.length) * 3 < mostAfterwards;

/** Brings a draft to the server, and leaves this device to go on with what was written since. */
class SaveTicketDraft extends Command.Service<SaveTicketDraft>()("staff/SaveTicketDraft", {
  args: {
    ...theirs,
    /** Whether the page may be gone before it is there. */
    isLast: Schema.Boolean,
  },
  success: Schema.toType(Schema.NullOr(DraftView)),
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { staffTickets } = yield* StaffQuestions;
      const { drop } = yield* Pad;
      return ({ isLast, owner, sheet }) => {
        const { draft, id, number, takesIn, ticketId } = sheet;
        const payload = { ...draft, number, takesIn };
        return staffTickets.saveDraft({ params: { id: ticketId, draftId: id }, payload }).pipe(
          Effect.provideService(FetchHttpClient.RequestInit, { keepalive: isLast && fitsAfterwards(draft) }),
          HttpApiClientError.wrap,
          Effect.timeoutOrElse({
            duration: patience,
            orElse: () => Effect.fail(new HttpApiClientError.HttpApiClientError({ kind: "TransportError" })),
          }),
          Effect.tap(drop(owner, sheet)),
        );
      };
    }),
  );
}
/** How long somebody has written on before it is saved, and how long it rests if that has failed. */
const paces = { usual: Duration.seconds(2), slow: Duration.seconds(15) };

/** A draft that the server does not have as it is here, or that was written in this window. */
const Kept = Schema.Struct({
  ...Sheet.fields,
  /** Whether it is the one on which they write in a ticket that is open here. */
  isHere: Schema.Boolean,
  /**
   * The last state that was sent, and the last one that the server has. Nothing waits for an answer before it is sent, as
   * the server knows by the numbers what is older.
   */
  sent: Schema.Int,
  saved: Schema.Int,
  /** Why it was not saved the last time: nobody was there, or it was not wanted. */
  trouble: Schema.NullOr(Schema.Literals(["unreachable", "refused"])),
  /** What the server said of it when it was saved, and since when it has something of it. */
  there: Schema.NullOr(Schema.Struct({ internal: Schema.Boolean, since: Schema.DateTimeUtc, at: Schema.DateTimeUtc })),
});
export type Kept = typeof Kept.Type;

/** What the pages are told of it. */
export const Written = Schema.Struct({
  /** What was written in this window, and what this device had from others. */
  sheets: Schema.Record(Schema.String, Kept),
  /** Whether the browser keeps what the server does not have yet. */
  canKeep: Schema.Boolean,
});
export type Written = typeof Written.Type;

/** A draft without its text. */
export const stateOf = ({ id, number }: DraftState): DraftState => ({ id, number });

/** What they have written of a ticket since they have opened it. */
export const writtenHere = ({ sheets }: Written, ticketId: TicketId): Kept | undefined =>
  Option.getOrUndefined(Array.findFirst(Record.values(sheets), (sheet) => sheet.isHere && sheet.ticketId === ticketId));

/**
 * What else was written there, before or in another window. It is told as soon as the server has said that it has it, or
 * does not take it, as it may be a part of an answer by then.
 */
export const writtenBefore = ({ sheets }: Written, tickets: ReadonlyArray<TicketId>): ReadonlyArray<Kept> =>
  Array.filter(
    Record.values(sheets),
    (sheet) =>
      !sheet.isHere && Array.contains(tickets, sheet.ticketId) && (!isUnsaved(sheet) || sheet.trouble !== null),
  );

/** The drafts of which it consists: itself, and those whose text stands in it. */
export const takenIn = (sheet: Kept | undefined): ReadonlyArray<DraftState> =>
  sheet === undefined ? [] : [stateOf(sheet), ...sheet.takesIn];

/** What of it would be lost with a step. */
export const holdingOf = ({ canKeep }: { readonly canKeep: boolean }, sheet: Kept | undefined): Holding =>
  sheet === undefined || !isUnsaved(sheet)
    ? "nothing"
    : canKeep
      ? "session"
      : sheet.trouble === null
        ? "window"
        : "page";

/** Whether the server lacks something of it. */
export const isUnsaved = ({ number, saved }: Kept): boolean => number > saved;
const isUnsent = ({ number, sent }: Kept): boolean => number > sent;

const Message = UiSchema.TaggedEnum({
  /** These tickets are open. */
  Opened: { tickets: Schema.Array(TicketId) },
  Found: { sheets: Schema.Array(Sheet) },
  Put: { isKept: Schema.Boolean },
  Wrote: {
    ticketId: TicketId,
    draft: DraftInput,
    /** The drafts whose text stands in it. */
    takesIn: Schema.Array(DraftState),
  },
  /** These drafts are an answer by now. */
  Finished: { takesIn: Schema.Array(DraftState) },
  /** They have paused, or are about to do something for which it has to be saved. */
  Rested: {},
  Turned: { isVisible: Schema.Boolean },
  Saved: { state: DraftState, kept: Schema.NullOr(DraftView) },
  NotSaved: { state: DraftState, failure: Failure },
});

const sheetOf = (sheet: Kept): Sheet => Struct.pick(sheet, ["id", "number", "ticketId", "draft", "takesIn"]);
const saving = (owner: AdminId, isLast: boolean) => (sheet: Kept) => {
  const state = stateOf(sheet);
  return SaveTicketDraft.make({ owner, sheet: sheetOf(sheet), isLast }).pipe(
    Command.match({
      onSuccess: (kept) => Message.Saved({ state, kept }),
      onFailure: (failure) => Message.NotSaved({ state, failure }),
    }),
  );
};
const putting = (owner: AdminId, sheet: Kept) =>
  Put.make({ owner, sheet: sheetOf(sheet) }).pipe(Command.map((isKept) => Message.Put({ isKept })));

const dropping = (owner: AdminId, state: DraftState) => Command.asNoop(Drop.make({ owner, state }));

/** Whether a draft is as it was in one of these states, or older. */
const isIn = (states: ReadonlyArray<DraftState>) => (sheet: DraftState) =>
  Array.some(states, ({ id, number }) => id === sheet.id && number >= sheet.number);

const byId = (sheets: ReadonlyArray<Kept>): Readonly<Record<string, Kept>> =>
  Record.fromIterableWith(sheets, (sheet) => [sheet.id, sheet]);

export const Sheets = Component.define({
  name: "Sheets",
  props: Schema.Struct({ owner: Schema.NullOr(AdminId) }),
  model: Written,
  message: Message,
  shares: {
    value: ({ model }) => model,
    receives: ["Wrote", "Finished", "Rested"],
    collects: { schema: TicketId, onChange: (tickets) => Message.Opened({ tickets }) },
  },
  // The server has it, or this device.
  restore: false,
}).make({
  init: ($) => {
    const { owner } = $.props;
    const begun = { sheets: {}, canKeep: true };
    return owner === null
      ? begun
      : $.set(begun).run(Find.make({ owner }).pipe(Command.map((sheets) => Message.Found({ sheets }))));
  },
  update: ($, message) => {
    const { model } = $;
    const { owner } = $.props;
    // Nobody writes here who is not signed in.
    if (owner === null) return model;
    const all = Record.values(model.sheets);
    const without = (states: ReadonlyArray<DraftState>) => Record.filter(model.sheets, Predicate.not(isIn(states)));
    const holding = (...sheets: ReadonlyArray<Kept>) => ({ ...model, sheets: { ...model.sheets, ...byId(sheets) } });
    /** Has the server get what it lacks of these. */
    const sending = (sheets: ReadonlyArray<Kept>, isLast = false) =>
      $.set(holding(...Array.map(sheets, (sheet) => ({ ...sheet, sent: sheet.number })))).run(
        ...Array.map(Array.filter(sheets, isUnsaved), saving(owner, isLast)),
      );

    return Message.match(message, {
      // Whoever comes back to a ticket begins a new sheet, and finds on it what the server has and what it does not have.
      Opened: ({ tickets }) => {
        const left = Array.filter(all, ({ isHere, ticketId }) => isHere && !Array.contains(tickets, ticketId));
        return sending(Array.map(left, (sheet) => ({ ...sheet, isHere: false })));
      },
      Found: ({ sheets }) =>
        sending(
          Array.map(sheets, (sheet) => ({
            ...sheet,
            isHere: false,
            sent: 0,
            saved: 0,
            trouble: null,
            there: null,
          })),
        ),
      Put: ({ isKept }) => ({ ...model, canKeep: isKept }),
      Wrote: ({ draft, takesIn, ticketId }) => {
        const before = writtenHere(model, ticketId);
        const taken = Array.union(before?.takesIn ?? [], takesIn);
        const isSame = Equal.equals(draft, before?.draft ?? draft) && Equal.equals(taken, before?.takesIn ?? []);
        if (before === undefined ? isSame && isBlank(draft) : isSame) return model;
        const sheet: Kept = {
          id: DraftId.make(SecureRandom.uuidV7Unsafe()),
          ticketId,
          isHere: true,
          sent: 0,
          saved: 0,
          there: null,
          ...before,
          draft,
          number: (before?.number ?? 0) + 1,
          takesIn: taken,
          // What was refused may be wanted now.
          trouble: before?.trouble === "unreachable" ? "unreachable" : null,
        };
        return $.set({ ...model, sheets: { ...without(takesIn), [sheet.id]: sheet } }).run(putting(owner, sheet));
      },
      Finished: ({ takesIn }) =>
        $.set({ ...model, sheets: without(takesIn) }).run(...Array.map(takesIn, (state) => dropping(owner, state))),
      Rested: () => sending(Array.filter(all, isUnsent)),
      // Whoever turns to something else may not come back. What is on its way already may end with the window, so it goes
      // out once more.
      Turned: ({ isVisible }) => (isVisible ? model : sending(all, true)),
      Saved: ({ kept, state: { id, number } }) => {
        const sheet = Option.getOrUndefined(Record.get(model.sheets, id));
        if (sheet === undefined || number < sheet.saved) return model;
        const now = { ...sheet, sent: Math.max(sheet.sent, number), saved: number, trouble: null };
        // Nothing is left of it there if it is a part of something else by now.
        return kept === null
          ? isUnsaved(now) || now.isHere
            ? holding({ ...now, there: null })
            : { ...model, sheets: Record.remove(model.sheets, id) }
          : holding({
              ...now,
              there: { internal: kept.internal, since: sheet.there?.since ?? kept.changedAt, at: kept.changedAt },
            });
      },
      // Without a connection it is tried again. What the server does not want it will not want later.
      NotSaved: ({ failure, state: { id, number } }) => {
        const sheet = Option.getOrUndefined(Record.get(model.sheets, id));
        // Something newer is on its way, or there.
        if (sheet === undefined || number < sheet.sent || number <= sheet.saved) return model;
        return holding(
          isDenial(failure) && !isPassing(failure)
            ? { ...sheet, trouble: "refused" }
            : { ...sheet, trouble: "unreachable", sent: sheet.saved },
        );
      },
    });
  },
  subscriptions: ({ model: { sheets } }) => {
    const unsent = Array.filter(Record.values(sheets), isUnsent);
    return [
      HtmlSubscription.onVisibility((isVisible) => Message.Turned({ isVisible })),
      Array.isReadonlyArrayNonEmpty(unsent) &&
        Subscription.make(
          "resting",
          Array.some(unsent, ({ trouble }) => trouble === null),
          (isUsual) => Stream.fromEffect(Effect.as(Effect.sleep(isUsual ? paces.usual : paces.slow), Message.Rested())),
        ),
    ];
  },
});

/** How it reaches the server, and this device. */
export const layer = Layer.mergeAll(Put.layer, Drop.layer, Find.layer, SaveTicketDraft.layer);

/** What readers tell it. */
export const { Finished, Rested, Wrote } = Message;
