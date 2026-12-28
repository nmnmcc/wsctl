/** Whether a page has come to life: not in what the server sends, and not when the browser takes that over. */
import { Schema, Stream } from "effect";
import { Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

const Message = UiSchema.TaggedEnum({ Came: {} });

export const Alive = Html.component({
  name: "Alive",
  model: Schema.Struct({ isAlive: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ isAlive: false }),
  update: { Came: () => ({ isAlive: true }) },
  subscriptions: ({ model: { isAlive } }) => [
    !isAlive && Subscription.make("coming", null, () => Stream.succeed(Message.Came())),
  ],
  parts: (_, { isAlive }) => ({ isAlive }),
});
