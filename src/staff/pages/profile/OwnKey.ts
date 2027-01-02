/** A key of an administrator, and the form that puts another one into its place. */
import { Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Front } from "#components/Front";
import { replacingKey } from "#components/KeyReplacing";
import { keyIn, KeyRecord } from "#components/Keys";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Words } from "#components/Words";
import { ApiKeyId } from "#domain/Ids";

import { commands } from "../../Client.ts";
import { keyPlaces, permissionsOfKey, usesOf, watching } from "../../Keys.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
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

const Replacing = replacingKey(ReplaceKey);

const { OwnKey: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Replaced: { id: ApiKeyId } });

export const OwnKey = Html.component({
  name: "OwnKey",
  props: Schema.Struct({ route: StaffRoute.subset(["OwnKey"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { keys: { query: ListOwnKeys, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Replaced: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, keys: own } = words.messages;
      const { params, search } = h.props.route;
      const { id } = params;

      return LoadedPage(h, words, keyIn(h.queries.keys, id), (key) => {
        const { description, expiresAt, isReplaced } = key;

        return Page(h, {
          props: { title: description },
          view: (page) =>
            h.div.children(
              KeyRecord(h, words, key, {
                title: page.title(h.h1),
                owner: null,
                permissions: permissionsOfKey(h, words, texts),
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
                        visit.sees("Log") && { label: texts.profile.keys.uses, icon: "schedule", href: usesOf(key) },
                        {
                          name: "remove",
                          label: common.remove,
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
                  form:
                    search.form === undefined
                      ? null
                      : Replacing(h, {
                          props: {
                            id,
                            expiresAt,
                            places: keyPlaces(visit.site),
                            back: StaffRoute.OwnKey.href({ params }),
                          },
                          onEmit: { Kept: (kept) => Message.Replaced(kept) },
                        }),
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([ListOwnKeys.layer, RemoveKey.layer, ReplaceKey.layer, watching]));
