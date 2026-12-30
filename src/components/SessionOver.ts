/**
 * What a page does once its session is over. It hears of it from the first answer that says so, as many pages ask for
 * something by themselves. The server knows best where to go on, so the page is asked for again, but not while something
 * on it is not saved. Who sends that is led to the sign-in in another window, and can send it again afterwards. Whoever is
 * on the way to another page gets there first, as asking for this one would stop them.
 */
import { Context, Effect, Layer, Schema, Stream, SubscriptionRef } from "effect";
import { HttpClient } from "effect/http";
import { Command, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton } from "./Button.ts";
import { Dialog } from "./Dialog.ts";
import { Arrive } from "./GoingOn.ts";
import { AskAgain, departures } from "./Leave.ts";
import { Unsaved } from "./Unsaved.ts";
import { Words } from "./Words.ts";

/** What the answers say of the session. It is over for whoever asks, and refuses whoever wants to change something. */
const Standing = Schema.Literals(["lasts", "over", "refuses"]);

/** Between the client of the API and the page. */
export class SessionStanding extends Context.Service<
  SessionStanding,
  SubscriptionRef.SubscriptionRef<typeof Standing.Type>
>()("wsctl/components/SessionStanding") {
  static readonly layer = Layer.effect(this, SubscriptionRef.make<typeof Standing.Type>("lasts"));
}

/**
 * Has a client tell of it. Only the end of a session makes the API answer 401. That it lasts is only known from a change
 * that is taken, as much of what a page asks for is told to visitors too.
 */
export const heeding = (standing: SessionStanding["Service"]) =>
  HttpClient.tap(({ request: { method }, status }) => {
    const isQuestion = method === "GET";
    if (status === 401) return SubscriptionRef.set(standing, isQuestion ? "over" : "refuses");
    return isQuestion || status >= 400 ? Effect.void : SubscriptionRef.set(standing, "lasts");
  });

const Turn = UiSchema.TaggedEnum({ Arrived: {} });

const Anew = Html.component({ name: "Anew", props: Schema.Struct({}), model: Schema.Null, message: Turn }).make({
  init: ($) => $.set(null).run(Arrive.make({}).pipe(Command.as(Turn.Arrived()))),
  update: { Arrived: ($) => $.run(AskAgain.make().pipe(Command.asNoop)) },
  view: (h) => h.span.attr("hidden", ""),
});

const Message = UiSchema.TaggedEnum({
  Told: { standing: Standing },
  Closed: {},
  /** The browser is about to load something else in this window. */
  Left: {},
  /** The page is still there after a while, as with a file that was only kept. */
  Stayed: {},
});

export const SessionOver = Html.component({
  name: "SessionOver",
  props: Schema.Struct({
    /** Where they sign in, and come back to this page. */
    door: Schema.String,
  }),
  model: Schema.Struct({ isOver: Schema.Boolean, isAsking: Schema.Boolean, isLeaving: Schema.Boolean }),
  message: Message,
  reads: { words: Words, unsaved: Unsaved },
}).make({
  init: () => ({ isOver: false, isAsking: false, isLeaving: false }),
  update: {
    Told: ($, { standing }) => ({
      ...$.model,
      isOver: standing !== "lasts",
      isAsking: standing === "refuses" || (standing === "over" && $.model.isAsking),
    }),
    // Whether they have signed in is told by the next answer.
    Closed: ($) => ({ ...$.model, isOver: false, isAsking: false }),
    Left: ($) => ({ ...$.model, isLeaving: true }),
    Stayed: ($) => ({ ...$.model, isLeaving: false }),
  },
  subscriptions: ({ model }) => [
    Subscription.make(
      "leaving",
      Stream.map(departures, () => Message.Left()),
    ),
    model.isLeaving &&
      Subscription.make("stay", Stream.fromEffect(Effect.as(Effect.sleep("30 seconds"), Message.Stayed()))),
    Subscription.make(
      "standing",
      Stream.unwrap(
        Effect.map(SessionStanding, (standing) =>
          Stream.map(SubscriptionRef.changes(standing), (told) => Message.Told({ standing: told })),
        ),
      ),
    ),
  ],
  view: (h, { isAsking, isLeaving, isOver }) => {
    const { unsaved, words } = h.reads;
    const { common, denial } = words.messages;
    if (isOver && !unsaved.isHolding) return isLeaving ? h.span.attr("hidden", "") : Anew(h, { props: {} });
    return Dialog(
      h,
      words,
      { title: denial.unauthorized.unknown, isOpen: isAsking, isQuestion: true, onClosed: Message.Closed() },
      h.p(common.signedOut),
      h.div
        .class("finish")
        .children(
          LinkButton(h, { label: common.signIn, look: "main", href: h.props.door })
            .attr("target", "_blank")
            .on("click", Message.Closed()),
          Button(h, { label: common.cancel, onPress: Message.Closed() }),
        ),
    );
  },
});
