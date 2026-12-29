/**
 * What stands around the pages while the server cannot be reached: that it is so, and how old all that they show is by now.
 * What staff do meanwhile is kept on this device (`Outbox.ts`), and goes out as soon as the server is there again.
 */
import { Array, DateTime, Duration, Effect, Layer, Schema, Stream, SubscriptionRef } from "effect";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Toaster } from "effect/ui/kit";

import * as Action from "#components/Action";
import { Button } from "#components/Button";
import { Noted } from "#components/Everything";
import { explain, Failure } from "#components/Failure";
import { Icon } from "#components/Icon";
import { Part } from "#components/Record";
import { Stated } from "#components/Show";
import { Table } from "#components/Table";
import { told } from "#components/Toasts";
import { type Wording, Words } from "#components/Words";
import { AdminId } from "#domain/Ids";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { Connection, Look } from "./Connection.ts";
import { Deed, Entry, News, Outbox, Upshot } from "./Outbox.ts";
import { Pad } from "./Pad.ts";
import { StaffRoute } from "./routes.ts";
import { Texts } from "./Texts.ts";

/** Does something that can wait. It ends as if it were done where the server is away, and is done later. */
export class Give extends Command.Service<Give>()("staff/Give", {
  args: { deed: Schema.toType(Deed) },
  success: Schema.toType(Upshot),
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ give }) =>
        ({ deed }) =>
          give(deed),
    ),
  );
}

/** Sends what somebody has here from before, or from another window, and what could not be sent the last time. */
class CarryOn extends Command.Service<CarryOn>()("staff/CarryOn", { args: { owner: AdminId } }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ carryOn, open }) =>
        ({ owner }) =>
          Effect.andThen(open(owner), carryOn),
    ),
  );
}
class Insist extends Command.Service<Insist>()("staff/InsistOn", {
  args: { key: Schema.String },
  success: Schema.Void,
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ insist }) =>
        ({ key }) =>
          insist(key),
    ),
  );
}
class Drop extends Command.Service<Drop>()("staff/DropUnsent", {
  args: { key: Schema.String },
  success: Schema.Void,
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Outbox,
      ({ drop }) =>
        ({ key }) =>
          drop(key),
    ),
  );
}
/** Leaves nothing here of whoever signs out. */
export class Forget extends Command.Service<Forget>()("staff/ForgetUnsent", { args: { owner: AdminId } }) {
  static readonly layer = this.toLayer(
    Effect.zipWith(
      Outbox,
      Pad,
      (outbox, pad) =>
        ({ owner }) =>
          Effect.andThen(outbox.forget, pad.forget(owner)),
    ),
  );
}
class Tell extends Command.Service<Tell>()("staff/TellOfUnsent", { args: { text: Schema.String } }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Toaster,
      (toaster) =>
        ({ text }) =>
          toaster.add(told(text).toast),
    ),
  );
}

const Message = UiSchema.TaggedEnum({
  /** Something was put away or has left. */
  Listed: { entries: Schema.toType(Schema.Array(Entry)) },
  /** How many drafts only this device has. */
  Counted: { drafts: Schema.Int },
  Heard: { lostSince: Schema.NullOr(Schema.DateTimeUtc) },
  Learnt: { news: News },
  /** They come back to the window, or the time has come. */
  Resumed: {},
  /** They want to know at once, or the browser has told of its own connection. */
  Asked: {},
});

const looking = Command.asNoop(Look.make());

/** How often it is looked whether the server is there again, and how often what it did not take is sent once more. */
const paces = { look: Duration.seconds(5), send: Duration.minutes(1) };
const ticking = <M>(name: string, pace: Duration.Duration, message: () => M) =>
  Subscription.make(name, Stream.tick(pace).pipe(Stream.drop(1), Stream.map(message)));

/** Around all pages, as what is done on one goes out while another is open. */
export const Offline = Component.define({
  name: "Offline",
  props: Schema.Struct({ owner: Schema.NullOr(AdminId) }),
  model: Schema.Struct({
    entries: Schema.toType(Schema.Array(Entry)),
    drafts: Schema.Int,
    lostSince: Schema.NullOr(Schema.DateTimeUtc),
  }),
  message: Message,
  shares: {
    value: ({ model: { drafts, entries, lostSince } }) => ({ lostSince, unsent: entries, drafts }),
    receives: ["Asked"],
  },
  reads: { texts: Texts },
  // The browser keeps it, and it may have left since.
  restore: false,
}).make({
  init: ($) => {
    const { owner } = $.props;
    const none = { entries: [], drafts: 0, lostSince: null };
    return owner === null ? none : $.set(none).run(CarryOn.make({ owner }).pipe(Command.asNoop));
  },
  update: ($, message) => {
    const { model } = $;
    const { owner } = $.props;
    const resumed = () => (owner === null ? model : $.run(CarryOn.make({ owner }).pipe(Command.asNoop)));
    return Message.match(message, {
      Listed: ({ entries }) => ({ ...model, entries }),
      Counted: ({ drafts }) => ({ ...model, drafts }),
      Heard: ({ lostSince }) => {
        const next = $.set({ ...model, lostSince });
        // All that the pages know is from before.
        return lostSince !== null || model.lostSince === null || owner === null
          ? next
          : next.run(CarryOn.make({ owner }).pipe(Command.asNoop), Command.asNoop(Noted.make()));
      },
      Learnt: ({ news }) =>
        news === "passed"
          ? $.run(Command.asNoop(Noted.make()))
          : $.run(Command.asNoop(Tell.make({ text: $.reads.texts.overview.offline.kept }))),
      Resumed: resumed,
      Asked: () => $.run(looking),
    });
  },
  subscriptions: ({ model: { entries, lostSince }, props: { owner } }) =>
    owner === null
      ? []
      : [
          Subscription.make(
            "outbox",
            Stream.unwrap(
              Effect.map(Outbox, ({ entries: all, news }) =>
                Stream.merge(
                  Stream.map(SubscriptionRef.changes(all), (listed) => Message.Listed({ entries: listed })),
                  Stream.map(news, (what) => Message.Learnt({ news: what })),
                ),
              ),
            ),
          ),
          Subscription.make(
            "drafts",
            Stream.unwrap(
              Effect.map(Pad, ({ unsaved }) =>
                Stream.map(SubscriptionRef.changes(unsaved), ({ length }) => Message.Counted({ drafts: length })),
              ),
            ),
          ),
          Subscription.make(
            "connection",
            Stream.unwrap(
              Effect.map(Connection, (connection) =>
                Stream.map(SubscriptionRef.changes(connection.lostSince), (since) =>
                  Message.Heard({ lostSince: since }),
                ),
              ),
            ),
          ),
          HtmlSubscription.onConnectivity(() => Message.Asked()),
          HtmlSubscription.onWindow("focus", () => Message.Resumed()),
          lostSince !== null && ticking("looking", paces.look, () => Message.Asked()),
          lostSince === null &&
            Array.some(entries, ({ stop }) => stop === null) &&
            ticking("sending", paces.send, () => Message.Resumed()),
        ],
});

/** What it needs in the browser. */
export const layer = Layer.mergeAll(Give.layer, CarryOn.layer, Forget.layer, Tell.layer, Look.layer, Noted.layer);

const timeOf = ({ format, openedAt }: Pick<Wording, "format" | "openedAt">, at: DateTime.Utc) =>
  format.dayOf(at) === format.dayOf(openedAt) ? format.time(at) : format.instant(at);

/** That the server is away, or has not taken something, on whatever page they are. */
export const OfflineNotice = Html.component({
  name: "OfflineNotice",
  props: Schema.Struct({
    /** Whether the page has the list of what is unsent. */
    hasList: Schema.Boolean,
  }),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({ Retried: {} }),
  reads: { words: Words, texts: Texts, offline: Offline },
}).make({
  init: () => null,
  update: { Retried: ($) => $.send(Offline, Message.Asked()) },
  view: (h) => {
    const { offline, texts, words } = h.reads;
    const { lostSince, unsent } = offline;
    const { offline: own } = texts.overview;
    const count = own.count(words.format.count(unsent.length));
    const leads = !h.props.hasList && Array.isReadonlyArrayNonEmpty(unsent);
    const text = lostSince === null ? count : own.lost(timeOf(words, lostSince));
    return h.div
      .class("as-is")
      .attr("role", "status")
      .children(
        (lostSince !== null || leads) &&
          h.aside
            .class("notice notice-warn")
            .attr("aria-label", lostSince === null ? own.unsent : own.away)
            .children(
              Icon(h, "warning"),
              h.p(text, leads && lostSince !== null && ["; ", count]),
              leads && h.a.attr("href", StaffRoute.Queue.href()).children(words.messages.common.show),
              lostSince !== null &&
                Button(h, { label: words.messages.common.retry, look: "text", onPress: { _tag: "Retried" } }),
            ),
      );
  },
});

const DropButton = Action.make("DropUnsent", Schema.String, { command: Drop, args: (key) => ({ key }) });
const InsistButton = Action.make("InsistOnUnsent", Schema.String, {
  command: Insist,
  args: (key) => ({ key }),
});

/** What somebody has done, in the words of the page: about what, what it was, and what they have written. */
const said = (deed: Deed, { overview, planning, support, titles }: StaffTexts, { format, messages }: Wording) => {
  const { step: about, todos: several } = overview.offline;
  const { common, vocabulary } = messages;
  const { Todo: todo } = vocabulary.queueKind;
  const settled = (isDone: boolean) => (isDone ? overview.queue.finish : planning.todos.reopen);
  return Deed.match(deed, {
    Reply: ({ input, number, ticketId: id }) => ({
      kind: titles.Ticket,
      name: number,
      href: StaffRoute.Ticket.href({ params: { id } }),
      action: input.internal === true ? support.ticket.note : support.ticket.answer,
      text: input.message,
    }),
    Settle: ({ isDone, title, todos }) => ({
      kind: todo,
      name: title ?? several(format.count(todos.length)),
      href: Array.match(todos, {
        onEmpty: () => null,
        onNonEmpty: ([id, ...others]) => (others.length === 0 ? StaffRoute.Todo.href({ params: { id } }) : null),
      }),
      action: settled(isDone),
      text: "",
    }),
    SettleStep: ({ isDone, step, title, todoId: id }) => ({
      kind: todo,
      name: title,
      href: StaffRoute.Todo.href({ params: { id } }),
      action: about(settled(isDone), step),
      text: "",
    }),
    AddTodo: ({ input }) => ({ kind: todo, name: input.title, href: null, action: common.add, text: input.text }),
    AddNote: ({ input }) => ({
      kind: titles.Note,
      name: input.title,
      href: null,
      action: common.add,
      text: input.text,
    }),
  });
};

/** All that is unsent, with what is in the way of it. Nothing leaves it that whoever wrote it has not deleted or sent. */
export const UnsentList = Html.component({
  name: "UnsentList",
  props: Schema.Struct({}),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, offline: Offline },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { offline, texts, words } = h.reads;
      const { offline: own, queue } = texts.overview;
      const { common } = words.messages;
      /** Several may be about the same ticket. */
      const called = (name: string, at: DateTime.Utc) => `${name} (${timeOf(words, at)})`;
      const rows = Array.map(offline.unsent, (entry) => ({ ...entry, ...said(entry.deed, texts, words) }));
      if (!Array.isReadonlyArrayNonEmpty(rows)) return h.span.attr("hidden", "");
      return Part(
        h,
        { title: own.unsent },
        Table(h, words, {
          rows,
          key: ({ key }) => key,
          columns: [
            { name: queue.kind, cell: ({ kind }) => kind },
            {
              name: queue.subject,
              isName: true,
              cell: ({ at, href, name, text }) =>
                h.div(
                  href === null ? Stated(h, name) : h.a.attr("href", href).children(name),
                  text !== "" &&
                    h.details
                      .class("small")
                      .children(
                        h.summary.attr("aria-label", common.about(own.text, called(name, at))).children(own.text),
                        h.p.class("written").children(text),
                      ),
                ),
            },
            {
              name: queue.action,
              cell: ({ action, stop }) =>
                h.div(
                  action,
                  stop !== null &&
                    h.div.class("late small").children(stop._tag === "Late" ? own.late : explain(stop.failure, words)),
                ),
            },
            {
              name: queue.time,
              cell: ({ at }) => h.time.attr("datetime", DateTime.formatIso(at)).children(timeOf(words, at)),
            },
            {
              name: null,
              cell: ({ action, at, key, name, stop }) =>
                h.div.class("actions").children(
                  stop !== null &&
                    InsistButton(h, {
                      key: "insist",
                      props: { subject: key, label: own.insist, object: called(name, at), look: "text" },
                    }),
                  DropButton(h, {
                    key: "drop",
                    props: {
                      subject: key,
                      label: common.remove,
                      object: called(name, at),
                      look: "text",
                      doubt: { question: common.about(action, name), consequence: own.dropped },
                    },
                  }),
                ),
            },
          ],
        }),
      );
    },
  })
  .pipe(Component.provide([Drop.layer, Insist.layer]));

/** What is still unsent as somebody signs out, which is deleted then. */
export const lostWith = ({ overview: { offline } }: StaffTexts, { format }: Pick<Wording, "format">, count: number) =>
  count === 0 ? null : { question: offline.count(format.count(count)), consequence: offline.dropped };
