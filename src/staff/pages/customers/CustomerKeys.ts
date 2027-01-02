/** The keys with which programs of a customer act in their account. Nobody else makes one, but staff can shut a program out. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { endingOf, keyRights, KeyState } from "#components/Keys";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { Part } from "#components/Record";
import { Day, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ApiKeyId, CustomerId } from "#domain/Ids";

import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class ListKeys extends UiHttpApi.QueryService<ListKeys>()("staff/ListCustomerKeys", {
  ...queries,
  group: "customerKeys",
  endpoint: "list",
}) {}
class RemoveKey extends UiHttpApi.CommandService<RemoveKey>()("staff/RemoveCustomerKey", {
  ...commands,
  group: "customerKeys",
  endpoint: "remove",
}) {}

const Menu = More.make("KeyMenu", Schema.Struct({ id: CustomerId, keyId: ApiKeyId }), {
  remove: More.doing({ command: RemoveKey, needs: "customers.access", args: (params) => ({ params }) }),
});

export const CustomerKeys = Html.component({
  name: "CustomerKeys",
  props: Schema.Struct({ id: CustomerId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { keys: { query: ListKeys, args: ({ props }) => ({ params: props }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const {
        texts: { setup, titles },
        words,
      } = h.reads;
      const { format, messages } = words;
      const { common, keys: own } = messages;
      const { id } = h.props;
      return Loaded(h, words, h.queries.keys, (keys) =>
        Array.isReadonlyArrayEmpty(keys)
          ? h.div.attr("hidden", "")
          : Part(
              h,
              { title: titles.ApiKeys },
              Table(h, words, {
                rows: keys,
                key: (key) => key.id,
                empty: { add: null },
                columns: [
                  {
                    name: own.description,
                    cell: (key) => h.div(key.description, h.div.class("faint small").children(h.code(endingOf(key)))),
                  },
                  { name: own.maker, cell: ({ maker }) => maker.name },
                  {
                    name: own.permissions,
                    cell: keyRights(h, words),
                  },
                  {
                    name: own.lastUsedAt,
                    cell: ({ lastUse }) => (lastUse === null ? own.never : Recent(h, words, lastUse.at)),
                  },
                  {
                    name: own.expiresAt,
                    isShort: true,
                    cell: ({ expiresAt }) =>
                      expiresAt === null ? own.endless : Day(h, words, format.dayOf(expiresAt)),
                  },
                  { name: setup.state, cell: (key) => KeyState(h, words, key) },
                  {
                    name: null,
                    cell: ({ description, id: keyId }) =>
                      Menu(h, {
                        key: keyId,
                        props: {
                          subject: { id, keyId },
                          about: description,
                          entries: [
                            {
                              name: "remove",
                              label: common.remove,
                              icon: "delete",
                              isBad: true,
                              doubt: { question: own.question(description), consequence: own.consequence },
                            },
                          ],
                        },
                      }),
                  },
                ],
              }),
            ),
      );
    },
  })
  .pipe(Component.provide([ListKeys.layer, RemoveKey.layer]));
