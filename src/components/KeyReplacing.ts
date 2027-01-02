/** In front of the page of a key, the form for another one that takes its place, and then that one. */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ApiKeyId } from "#domain/Ids";
import { ApiKeySecret } from "#domain/Keys";
import { Replacement } from "#domain/Secrets";

import * as Fields from "./Fields.ts";
import * as Form from "./Form.ts";
import { FreshKey, KeyPlaces } from "./FreshKey.ts";
import { OverlapField } from "./Overlap.ts";
import { Words } from "./Words.ts";

const Message = UiSchema.TaggedEnum({ Replaced: { secret: ApiKeySecret }, Kept: {} });
const Events = UiSchema.TaggedEnum({ Kept: { id: ApiKeyId } });

/**
 * It is no part of the page itself: the browser makes whatever holds a secret anew, and a page that did would be empty for a
 * moment after it had arrived.
 */
export const replacingKey = <R>(
  command: Form.Sender<{ readonly params: { readonly id: ApiKeyId }; readonly payload: Replacement }, ApiKeySecret, R>,
) => {
  const ReplaceForm = Form.about("ReplaceForm", ApiKeyId, {
    input: Replacement,
    command,
    args: (payload, id) => ({ params: { id }, payload }),
    isOnceOnly: true,
  });
  return Html.component({
    name: "Replacing",
    props: Schema.Struct({
      id: ApiKeyId,
      /** When the former key ends without another one. */
      expiresAt: Schema.NullOr(Schema.DateTimeUtc),
      places: KeyPlaces,
      /** Where the page is without this in front of it. */
      back: Schema.String,
    }),
    model: Schema.Struct({ fresh: Schema.NullOr(ApiKeySecret) }),
    message: Message,
    events: Events,
    reads: { words: Words },
  }).make({
    init: () => ({ fresh: null }),
    update: {
      Replaced: (_, { secret }) => ({ fresh: secret }),
      Kept: ($) =>
        $.model.fresh === null ? $.model : $.set({ fresh: null }).emit(Events.Kept({ id: $.model.fresh.id })),
    },
    view: (h, { fresh }) => {
      const { words } = h.reads;
      const { keys: own } = words.messages;
      const { back, expiresAt, id, places } = h.props;
      return fresh === null
        ? ReplaceForm(h, {
            props: { subject: id, initial: { days: 7 }, success: null },
            onEmit: { Sent: ({ result }) => Message.Replaced({ secret: result }) },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                OverlapField(words, fields, fields.cell("days"), { label: own.former, endsAnyway: expiresAt }),
                fields.finish(own.replace, back),
              );
            },
          })
        : FreshKey(h, { props: { secret: fresh, places, isInFront: true }, onEmit: { Kept: () => Message.Kept() } });
    },
  });
};
