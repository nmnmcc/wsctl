/** A key of an administrator, and the form that puts another one into its place. */
import { Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Words } from "#components/Words";
import { ApiKeyId } from "#domain/Ids";
import { Replacement } from "#domain/Secrets";
import { ApiKeySecret } from "#domain/Staff";

import { commands } from "../../Client.ts";
import { keyIn, KeyRecord, usesOf } from "../../Keys.ts";
import { OverlapField } from "../../Overlap.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { FreshKey } from "./FreshKey.ts";
import { group, ListOwnKeys } from "./Keys.ts";

class RemoveKey extends UiHttpApi.CommandService<RemoveKey>()("staff/RemoveOwnKey", {
  ...commands,
  group,
  endpoint: "removeKey",
}) {}
class ReplaceKey extends UiHttpApi.CommandService<ReplaceKey>()("staff/ReplaceKey", {
  ...commands,
  group,
  endpoint: "replaceKey",
}) {}

const Menu = More.make("KeyMenu", ApiKeyId, {
  remove: More.doing({
    command: RemoveKey,
    args: (id: ApiKeyId) => ({ params: { id } }),
    backTo: () => StaffRoute.OwnKeys.href(),
  }),
});

const ReplaceForm = Form.about("ReplaceForm", ApiKeyId, {
  input: Replacement,
  command: ReplaceKey,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});

const { OwnKey: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Replaced: { secret: ApiKeySecret }, Kept: {} });

/**
 * In front of the page, the form for another key, and then that key. It is no part of the page itself: the browser makes
 * whatever holds a secret anew, and a page that did would be empty for a moment after it had arrived.
 */
const Replacing = Html.component({
  name: "Replacing",
  props: Schema.Struct({
    id: ApiKeyId,
    /** When the former key ends without another one. */
    expiresAt: Schema.NullOr(Schema.DateTimeUtc),
  }),
  model: Schema.Struct({ fresh: Schema.NullOr(ApiKeySecret) }),
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => ({ fresh: null }),
    update: {
      Replaced: (_, { secret }) => ({ fresh: secret }),
      Kept: ($) =>
        $.model.fresh === null
          ? $.model
          : $.set({ fresh: null }).run(address.push({ params: { id: $.model.fresh.id } }).pipe(Command.asNoop)),
    },
    view: (h, { fresh }) => {
      const { texts, words } = h.reads;
      const { keys: own } = texts.profile;
      const { expiresAt, id } = h.props;
      return fresh === null
        ? ReplaceForm(h, {
            props: { subject: id, initial: { days: 7 }, success: null },
            onEmit: { Sent: ({ result }) => Message.Replaced({ secret: result }) },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                OverlapField(words, texts, fields, fields.cell("days"), { label: own.former, endsAnyway: expiresAt }),
                fields.finish(own.replace, StaffRoute.OwnKey.href({ params: { id } })),
              );
            },
          })
        : FreshKey(h, { props: { secret: fresh, isInFront: true }, onEmit: { Kept: () => Message.Kept() } });
    },
  })
  .pipe(Component.provide(ReplaceKey.layer));

export const OwnKey = Html.component({
  name: "OwnKey",
  props: Schema.Struct({ route: StaffRoute.subset(["OwnKey"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { keys: { query: ListOwnKeys, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { keys: own } = texts.profile;
      const { messages } = words;
      const { params, search } = h.props.route;
      const { id } = params;

      return LoadedPage(h, words, keyIn(h.queries.keys, id), (key) => {
        const { description, expiresAt, isReplaced } = key;

        return Page(h, {
          props: { title: description },
          view: (page) =>
            h.div.children(
              KeyRecord(h, words, texts, key, {
                title: page.title(h.h1),
                hasOwner: false,
                actions: [
                  !isReplaced &&
                    Opening(h, {
                      props: {
                        label: own.replace,
                        href: StaffRoute.OwnKey.href({ params, search: { form: "replace" } }),
                        look: "side",
                      },
                    }),
                  Menu(h, {
                    props: {
                      subject: id,
                      entries: More.possible([
                        visit.sees("Log") && { label: own.uses, icon: "schedule", href: usesOf(key) },
                        {
                          name: "remove",
                          label: messages.common.remove,
                          icon: "delete",
                          isBad: true,
                          doubt: { question: own.question(description), consequence: own.consequence },
                        },
                      ]),
                    },
                  }),
                ],
              }),
              Front(h, {
                props: { title: search.form === undefined ? null : own.replacing(description), name: "form" },
                slots: {
                  form: search.form === undefined ? null : Replacing(h, { props: { id, expiresAt } }),
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([ListOwnKeys.layer, RemoveKey.layer]));
