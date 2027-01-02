/**
 * A key that was just made. It is shown only this once, with a call that tries
 * it, and tells when that call has come. Whoever leaves before they have it is
 * asked first.
 */
import { Option, Redacted, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Query, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ApiKeyId } from "#domain/Ids";
import { ApiKeySecret, KeyUse } from "#domain/Keys";
import { Step } from "#entrance/Step";

import { Button } from "./Button.ts";
import { Copyable } from "./Copyable.ts";
import { known } from "./Everything.ts";
import { Failure } from "./Failure.ts";
import { Manuals, UseStatus } from "./Keys.ts";
import { Part } from "./Record.ts";
import { Facts, Moment, Status } from "./Show.ts";
import { Unsaved } from "./Unsaved.ts";
import { Words } from "./Words.ts";

/** What the keys of a side are for: the call that tries one, and where all calls are described. */
export const KeyPlaces = Schema.Struct({
  trial: Schema.String,
  /** For people. Those of an operator are not sent to another website. */
  reference: Schema.NullOr(Schema.String),
  /** For programs. */
  openapi: Schema.String,
});

/**
 * The last call with a key. Somebody tries it in another window, and looks here for what comes of it. Each side asks its
 * own part of the API.
 */
export class WatchKey extends Query.Service<WatchKey>()("WatchKey", {
  ...known,
  args: { id: ApiKeyId },
  success: Schema.NullOr(KeyUse),
  error: Failure,
  refetchInterval: "3 seconds",
  server: false,
}) {}

const Message = UiSchema.TaggedEnum({ Pressed: {} });
const Events = UiSchema.TaggedEnum({ Kept: {} });

export const FreshKey = Html.component({
  name: "FreshKey",
  props: Schema.Struct({
    secret: ApiKeySecret,
    places: KeyPlaces,
    /** Whether it is in front of a page, which nobody leaves by accident. */
    isInFront: Schema.Boolean,
  }),
  model: Schema.Struct({ isKept: Schema.Boolean }),
  message: Message,
  events: Events,
  reads: {
    words: Words,
    unsaved: {
      provider: Unsaved,
      optional: true,
      report: ({ isKept }, { isInFront }) => (isKept ? "nothing" : isInFront ? "front" : "page"),
    },
  },
  queries: { use: { query: WatchKey, args: ({ props: { secret } }) => ({ id: secret.id }) } },
}).make({
  init: () => ({ isKept: false }),
  update: { Pressed: ($) => $.set({ isKept: true }).emit(Events.Kept()) },
  view: (h) => {
    const { words } = h.reads;
    const { keys: own } = words.messages;
    const { places, secret } = h.props;
    const key = Redacted.value(secret.key);
    const use = Option.getOrNull(AsyncResult.value(h.queries.use));
    const shown = h.div.class("stack stack-l").children(
      Part(
        h,
        { title: own.fresh, more: h.span.class("faint small").children(own.freshHint) },
        h.p(h.code(Copyable(h, { key: "key", props: { text: key, about: own.fresh } }))),
      ),
      Part(
        h,
        { title: own.trial },
        h.p(
          h.code(
            Copyable(h, {
              key: "call",
              props: { text: `curl --header "Authorization: Bearer ${key}" ${places.trial}`, about: own.trial },
            }),
          ),
        ),
        Manuals(h, words, places),
      ),
      Part(
        h,
        { title: use === null ? own.firstCall : own.lastCall },
        h.div.attr("role", "status").children(
          use === null
            ? Status(h, "quiet", own.waiting)
            : Facts(h, [
                [own.time, Moment(h, words, use.at)],
                [own.from, h.code(use.from)],
                [own.result, UseStatus(h, use.status)],
              ]),
        ),
      ),
      h.div(Button(h, { label: own.kept, look: "main", onPress: Message.Pressed() })),
    );
    return Step(h, { slots: { step: shown } });
  },
});
