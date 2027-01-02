/** A key of any administrator, for those who manage the staff. Whoever has it can do what its owner may, so nobody else replaces it. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { keyIn, KeyRecord } from "#components/Keys";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Words } from "#components/Words";
import { ApiKeyId } from "#domain/Ids";

import { commands } from "../../Client.ts";
import { permissionsOfKey, usesOf } from "../../Keys.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListKeys } from "./ApiKeys.ts";

class RemoveKey extends UiHttpApi.CommandService<RemoveKey>()("staff/RemoveKey", {
  ...commands,
  group: "admins",
  endpoint: "removeKey",
}) {}

const Menu = More.make("KeyMenu", ApiKeyId, {
  remove: More.doing({
    command: RemoveKey,
    needs: "admins.delete",
    args: (id: ApiKeyId) => ({ params: { id } }),
    backTo: () => StaffRoute.ApiKeys.href(),
  }),
});

export const ApiKey = Html.component({
  name: "ApiKey",
  props: Schema.Struct({ route: StaffRoute.subset(["ApiKey"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { keys: { query: ListKeys, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, keys: own } = words.messages;
      const { id } = h.props.route.params;

      return LoadedPage(h, words, keyIn(h.queries.keys, id), (key) =>
        Page(h, {
          props: { title: key.description },
          view: (page) =>
            KeyRecord(h, words, key, {
              title: page.title(h.h1),
              owner: { label: texts.setup.keys.admin, of: ({ admin }) => admin.name },
              permissions: permissionsOfKey(h, words, texts),
              actions: [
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
                        doubt: { question: own.question(key.description), consequence: own.consequence },
                      },
                    ]),
                  },
                }),
              ],
            }),
        }),
      );
    },
  })
  .pipe(Component.provide([ListKeys.layer, RemoveKey.layer]));
