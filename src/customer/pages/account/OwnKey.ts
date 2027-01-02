/** A key for an account, and the form that puts another one into its place. */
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
import { CustomerRoute } from "../../routes.ts";
import { Visit } from "../../Visit.ts";
import { group, keyPlaces, ListOwnKeys, permissionsOfKey, watching } from "./Keys.ts";

class RemoveKey extends UiHttpApi.CommandService<RemoveKey>()("customer/RemoveKey", {
  ...commands,
  group,
  endpoint: "remove",
}) {}
class ReplaceKey extends UiHttpApi.CommandService<ReplaceKey>()("customer/ReplaceKey", {
  ...commands,
  group,
  endpoint: "replace",
}) {}

const Menu = More.make("KeyMenu", ApiKeyId, {
  remove: More.doing({
    command: RemoveKey,
    args: (id: ApiKeyId) => ({ params: { id } }),
    backTo: () => CustomerRoute.OwnKeys.href(),
  }),
});

const Replacing = replacingKey(ReplaceKey);

const { OwnKey: address } = Router.navigable(CustomerRoute);

const Message = UiSchema.TaggedEnum({ Replaced: { id: ApiKeyId } });

export const OwnKey = Html.component({
  name: "OwnKey",
  props: Schema.Struct({ route: CustomerRoute.subset(["OwnKey"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, visit: Visit },
  queries: { keys: { query: ListOwnKeys, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Replaced: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const {
        visit: { person, site },
        words,
      } = h.reads;
      const { common, keys: own } = words.messages;
      const { params, search } = h.props.route;
      const { id } = params;

      return LoadedPage(h, words, keyIn(h.queries.keys, id), (key) => {
        const { description, expiresAt, isReplaced, maker, mayChange } = key;
        // The new key would be theirs, and may be told to nobody else.
        const mayReplace = !isReplaced && site.customerKeys && maker.id === person?.id;

        return Page(h, {
          props: { title: description },
          view: (page) =>
            h.div.children(
              KeyRecord(h, words, key, {
                title: page.title(h.h1),
                owner: { label: own.maker, of: () => maker.name },
                access: mayChange ? own.mayChange : own.readOnly,
                permissions: permissionsOfKey(h, words),
                actions: [
                  mayReplace &&
                    Opening(h, {
                      props: {
                        label: own.replace,
                        href: CustomerRoute.OwnKey.href({ params, search: { form: "replace" } }),
                        look: "side",
                      },
                    }),
                  Menu(h, {
                    props: {
                      subject: id,
                      entries: More.possible([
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
                props: {
                  title: search.form === undefined || !mayReplace ? null : own.replacing(description),
                  name: "form",
                },
                slots: {
                  form:
                    search.form === undefined || !mayReplace
                      ? null
                      : Replacing(h, {
                          props: {
                            id,
                            expiresAt,
                            places: keyPlaces(site),
                            back: CustomerRoute.OwnKey.href({ params }),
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
