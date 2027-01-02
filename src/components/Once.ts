/**
 * What is told once, such as a code that nobody can show again. It stands in front of all pages until somebody closes it.
 * The call that has the answer tells it, and no part of the page: that may be gone by then, as what was done can take away
 * what it was done with, and somebody may have closed the form that they have sent.
 */
import { Array, Context, Effect, Fiber, Layer, Option, Queue, Redacted, Schema, Stream } from "effect";
import { Router, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "./Button.ts";
import { Copyable } from "./Copyable.ts";
import { Dialog } from "./Dialog.ts";
import { Facts } from "./Show.ts";
import { Words } from "./Words.ts";

/** What whoever reads it has done, and what the answer is called. */
export const Called = Schema.Struct({
  title: Schema.String,
  label: Schema.String,
  /** What the address calls the form that it was done with, if there was one. It is closed first, and has the focus go back. */
  form: Schema.String,
});
type Called = typeof Called.Type;

const Told = Schema.Struct({ ...Called.fields, secret: Schema.Redacted(Schema.String) });

/** Between the calls and the window in front of the pages. */
export class Once extends Context.Service<Once, Queue.Queue<typeof Told.Type>>()("wsctl/components/Once") {
  static readonly layer = Layer.effect(this, Queue.unbounded<typeof Told.Type>());
}

/** Has something secret told that comes of a call. It is waited for also if whoever asked does not any more. */
export const telling =
  (once: Once["Service"], called: Called) =>
  <A extends { readonly secret: Redacted.Redacted | null }, E, R>(call: Effect.Effect<A, E, R>) =>
    call.pipe(
      Effect.tap(({ secret }) => (secret === null ? Effect.void : Queue.offer(once, { ...called, secret }))),
      Effect.forkDetach,
      Effect.flatMap(Fiber.join),
    );

const Message = UiSchema.TaggedEnum({ Came: { told: Told }, Closed: {} });

/** Whether an address has something in front of its page. */
const isOpen = (form: string, url: string) => new URL(url, "https://here.invalid").searchParams.has(form);

const coming = Subscription.make(
  "coming",
  Stream.unwrap(
    Effect.gen(function* () {
      const once = yield* Once;
      const { changes } = yield* Router.Router;
      return Stream.fromQueue(once).pipe(
        Stream.mapEffect((told) =>
          changes.pipe(
            Stream.filter(({ url }) => !isOpen(told.form, url)),
            Stream.runHead,
            Effect.as(Message.Came({ told })),
          ),
        ),
      );
    }),
  ),
);

/** The window itself. */
export const ToldOnce = Html.component({
  name: "ToldOnce",
  /** All that nobody has closed yet, and how many were closed. */
  model: Schema.Struct({ told: Schema.Array(Told), closed: Schema.Int }),
  message: Message,
  reads: { words: Words },
}).make({
  init: () => ({ told: [], closed: 0 }),
  update: {
    Came: ($, { told }) => ({ ...$.model, told: [...$.model.told, told] }),
    Closed: ({ model }) => ({ told: Array.drop(model.told, 1), closed: model.closed + 1 }),
  },
  subscriptions: () => [coming],
  view: (h, { closed, told }) => {
    const { words } = h.reads;
    const { common, keys } = words.messages;
    const first = Option.getOrNull(Array.head(told));
    return Dialog(
      h,
      words,
      { title: first?.title ?? "", isOpen: first !== null, isRead: true, onClosed: Message.Closed() },
      first !== null &&
        h.div
          .class("stack")
          .children(
            Facts(h, [
              [
                first.label,
                Copyable(h, { key: `${closed}`, props: { text: Redacted.value(first.secret), about: first.label } }),
              ],
            ]),
            h.p.class("faint").children(keys.freshHint),
          ),
      h.div.class("finish").children(Button(h, { label: common.close, look: "main", onPress: Message.Closed() })),
    );
  },
});
