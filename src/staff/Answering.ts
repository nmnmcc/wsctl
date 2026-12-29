/**
 * What whoever answers tickets does there, for as long as the window is open: what they write is saved, colleagues see
 * which ticket they have open, and an answer that waits to be sent can be taken back from whatever page comes next.
 */
import { Array, DateTime, Duration, Effect, Layer, Predicate, Record, Schedule, Schema, Stream } from "effect";
import { Command, Component, Router, Subscription, UiHttpApi, UiSchema } from "effect/ui";
import { HtmlSubscription } from "effect/ui/html";
import { Toaster } from "effect/ui/kit";

import { explain, Failure } from "#components/Failure";
import { reversible, told } from "#components/Toasts";
import { undone } from "#components/Undo";
import { Words } from "#components/Words";
import { Drafts, DraftView, Present, Sending, without } from "#domain/Drafts";
import { AdminId, TicketId } from "#domain/Ids";

import { aside, commands } from "./Client.ts";
import { StaffRoute } from "./routes.ts";
import { Sheets, takenIn } from "./Sheets.ts";
import { Texts } from "./Texts.ts";

class TakeDraft extends UiHttpApi.CommandService<TakeDraft>()("staff/TakeDraft", {
  ...commands,
  group: "staffTickets",
  endpoint: "takeDraft",
}) {}
class TakeBack extends UiHttpApi.CommandService<TakeBack>()("staff/TakeBackAnswer", {
  ...commands,
  group: "staffTickets",
  endpoint: "takeBack",
}) {}
/** Looks what has become of an answer, and has the page look for it, too. */
class LookAfter extends UiHttpApi.CommandService<LookAfter>()("staff/LookAfterAnswer", {
  ...commands,
  group: "staffTickets",
  endpoint: "drafts",
}) {}
class Arrive extends UiHttpApi.CommandService<Arrive>()("staff/ArriveAtTicket", {
  ...aside,
  group: "staffTickets",
  endpoint: "arrive",
}) {}
class Leave extends UiHttpApi.CommandService<Leave>()("staff/LeaveTicket", {
  ...aside,
  group: "staffTickets",
  endpoint: "leave",
}) {}

/** Tells something wherever they are by now, as what is told on a page goes with it. */
class Tell extends Command.Service<Tell>()("staff/TellOfAnswer", {
  args: { text: Schema.String, action: Schema.NullOr(Schema.String) },
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Toaster,
      (toaster) =>
        ({ action, text }) =>
          toaster.add((action === null ? told(text) : reversible(sentId, text, action, waits)).toast),
    ),
  );
}

/** What is told of an answer has this name, and takes the place of what was told of the one before. */
const sentId = "sent-answer";

/** How long there is something to take back. */
const waits = Duration.seconds(30);
/** The server looks every few seconds what is to be sent. */
const settles = Duration.seconds(6);
/** Whoever is not heard of for two minutes counts as gone. */
const pulse = Schedule.spaced("20 seconds");
/** An answer that is sent in a moment. */
const Waiting = Schema.Struct({ ticketId: TicketId, sending: Sending });
/** Drafts that come into the field from elsewhere. */
export const Returned = Schema.Struct({
  ticketId: TicketId,
  drafts: Schema.Array(DraftView),
  /** Whether they go below what stands there, as what a colleague has begun does, and not above it. */
  isBelow: Schema.Boolean,
});
export type Returned = typeof Returned.Type;

/** The ticket that a page shows. */
const Shown = Schema.Struct({
  ticketId: TicketId,
  /** An answer that was sent before the page was there, and waits. */
  sending: Schema.NullOr(Sending),
});

const Message = UiSchema.TaggedEnum({
  Opened: { shown: Schema.NullOr(Shown) },
  Turned: { isVisible: Schema.Boolean },
  Ticked: {},
  Met: { ticketId: TicketId, present: Schema.Array(Present) },
  /** They have sent an answer just now. */
  Sent: Waiting.fields,
  Settled: {},
  Looked: { ticketId: TicketId, drafts: Schema.NullOr(Drafts) },
  TookBack: { ticketId: TicketId },
  CameBack: { ticketId: TicketId, draft: DraftView },
  /** They go on with what a colleague has begun. */
  TookOver: { ticketId: TicketId, from: AdminId },
  Taken: { ticketId: TicketId, draft: DraftView },
  Failed: { failure: Failure },
});

const { Ticket: address } = Router.navigable(StaffRoute);

const arriving = (ticketId: TicketId) =>
  Arrive.make({ params: { id: ticketId } }).pipe(
    Command.match({
      onSuccess: (present) => Message.Met({ ticketId, present }),
      onFailure: () => Message.Met({ ticketId, present: [] }),
    }),
  );
const leaving = (ticketId: TicketId) =>
  Leave.make({ params: { id: ticketId } }).pipe(
    Command.match({ onSuccess: () => Component.noop, onFailure: () => Component.noop }),
  );
const looking = (ticketId: TicketId) =>
  LookAfter.make({ params: { id: ticketId } }).pipe(
    Command.match({
      onSuccess: (drafts) => Message.Looked({ ticketId, drafts }),
      onFailure: () => Message.Looked({ ticketId, drafts: null }),
    }),
  );
const telling = (text: string, action: string | null = null) => Command.asNoop(Tell.make({ text, action }));

/** It is around all pages, as an answer is still on its way when the next page is there. */
export const Answering = Component.define({
  name: "Answering",
  model: Schema.Struct({
    /** The ticket that is open. */
    open: Schema.NullOr(TicketId),
    isVisible: Schema.Boolean,
    /** Who else has it open. */
    present: Schema.Array(Present),
    sent: Schema.NullOr(Waiting),
    /** How often it was looked after. */
    looks: Schema.Int,
    returned: Schema.NullOr(Returned),
  }),
  message: Message,
  shares: {
    value: ({ model: { present, returned, sent } }) => ({ present, returned, sent }),
    receives: ["Sent", "TookBack", "TookOver"],
    collects: {
      schema: Shown,
      onChange: (shown) => Message.Opened({ shown: shown[0] ?? null }),
    },
  },
  reads: { words: Words, texts: Texts, sheets: Sheets },
  // The server has what is on its way.
  restore: false,
}).make({
  init: () => ({ open: null, isVisible: true, present: [], sent: null, looks: 0, returned: null }),
  update: ($, message) => {
    const { model } = $;
    const { sheets, texts, words } = $.reads;
    const { composer: own } = texts.support;

    return Message.match(message, {
      Opened: ({ shown }) => {
        const open = shown?.ticketId ?? null;
        const waiting = shown === null || shown.sending === null ? null : { ...shown, sending: shown.sending };
        const next = {
          ...model,
          sent: model.sent ?? waiting,
          // By the time that they come back the server says what there is.
          returned: open === null || open === model.returned?.ticketId ? model.returned : null,
        };
        return open === model.open
          ? next
          : $.set({ ...next, open, present: [] }).run(...(model.open === null ? [] : [leaving(model.open)]));
      },
      Turned: ({ isVisible }) => ({ ...model, isVisible }),
      Ticked: () => (model.open === null ? model : $.run(arriving(model.open))),
      Met: ({ present, ticketId }) => (ticketId === model.open ? { ...model, present } : model),
      Sent: (waiting) =>
        $.set({ ...model, sent: waiting }).run(
          telling(own.goesOut(words.format.duration(waits)), words.messages.common.undo),
        ),
      Settled: () => (model.sent === null ? model : $.run(looking(model.sent.ticketId))),
      Looked: ({ drafts, ticketId }) => {
        const { sent } = model;
        if (sent?.ticketId !== ticketId) return model;
        const looked = { ...model, looks: model.looks + 1 };
        if (drafts?.sending != null) return looked;
        const unsent = Array.filter(
          without(drafts?.own ?? [], Array.flatMap(Record.values(sheets.sheets), takenIn)),
          (draft) => Predicate.isNotNull(draft.unsent),
        );
        const over = { ...looked, sent: null };
        return Array.isReadonlyArrayEmpty(unsent)
          ? over
          : $.set({ ...over, returned: { ticketId, drafts: unsent, isBelow: false } }).run(telling(own.unsent));
      },
      TookBack: ({ ticketId }) =>
        $.run(
          TakeBack.make({ params: { id: ticketId } }).pipe(
            Command.match({
              onSuccess: (draft) => Message.CameBack({ ticketId, draft }),
              onFailure: (failure) => Message.Failed({ failure }),
            }),
          ),
        ),
      CameBack: ({ draft, ticketId }) => {
        const next = $.set({
          ...model,
          returned: { ticketId, drafts: [draft], isBelow: false },
          sent: model.sent?.ticketId === ticketId ? null : model.sent,
        });
        return ticketId === model.open
          ? next
          : next.run(address.push({ params: { id: ticketId } }).pipe(Command.asNoop));
      },
      TookOver: ({ from, ticketId }) =>
        $.run(
          TakeDraft.make({ params: { id: ticketId }, payload: { adminId: from } }).pipe(
            Command.match({
              onSuccess: (draft) => Message.Taken({ ticketId, draft }),
              onFailure: (failure) => Message.Failed({ failure }),
            }),
          ),
        ),
      Taken: ({ draft, ticketId }) =>
        $.set({ ...model, returned: { ticketId, drafts: [draft], isBelow: true } }).run(arriving(ticketId)),
      Failed: ({ failure }) => $.run(telling(explain(failure, words))),
    });
  },
  subscriptions: ({ model: { isVisible, looks, open, sent } }) => [
    HtmlSubscription.onVisibility((visible) => Message.Turned({ isVisible: visible })),
    open !== null &&
      isVisible &&
      Subscription.make("visiting", open, () =>
        Stream.concat(Stream.succeed(0), Stream.fromSchedule(pulse)).pipe(Stream.map(() => Message.Ticked())),
      ),
    sent !== null && undone(sentId, () => Message.TookBack({ ticketId: sent.ticketId })),
    sent !== null &&
      Subscription.make("settling", [sent.ticketId, DateTime.toEpochMillis(sent.sending.sendsAt), looks], () =>
        Stream.fromEffect(
          Effect.gen(function* () {
            const now = yield* DateTime.now;
            const until = DateTime.addDuration(sent.sending.sendsAt, settles);
            yield* Effect.sleep(DateTime.isGreaterThan(until, now) ? DateTime.distance(now, until) : settles);
            return Message.Settled();
          }),
        ),
      ),
  ],
});

/** How it reaches the server and the edge of the window. */
export const layer = Layer.mergeAll(
  TakeDraft.layer,
  TakeBack.layer,
  LookAfter.layer,
  Arrive.layer,
  Leave.layer,
  Tell.layer,
);

/** What readers tell it. */
export const { Sent, TookBack, TookOver } = Message;
