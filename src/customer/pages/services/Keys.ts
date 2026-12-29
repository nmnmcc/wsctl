/** The SSH keys that get into a website beside its password, as its panel keeps them. */
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Query, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Copyable } from "#components/Copyable";
import { known } from "#components/Everything";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Day } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { OwnServiceView } from "#domain/Services";
import { NewSiteKey } from "#domain/SiteKeys";

import { commands, outside } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { hrefOf, visit } from "./Address.ts";

const group = "services";
const SiteKeysTag = Query.Tag("siteKeys");

class ListKeys extends UiHttpApi.QueryService<ListKeys>()("customer/ListSshKeys", {
  ...outside,
  group,
  endpoint: "sshKeys",
  staleTime: "5 minutes",
  tags: [...known.tags, SiteKeysTag],
}) {}

const changing = { ...commands, group, invalidates: () => [SiteKeysTag] } as const;
class AddKey extends UiHttpApi.CommandService<AddKey>()("customer/AddSshKey", {
  ...changing,
  endpoint: "addSshKey",
}) {}
class RemoveKey extends UiHttpApi.CommandService<RemoveKey>()("customer/RemoveSshKey", {
  ...changing,
  endpoint: "removeSshKey",
}) {}

const KeyForm = Form.about("SshKeyForm", ServiceId, {
  input: NewSiteKey,
  command: AddKey,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});
const RemoveButton = Action.make("RemoveSshKey", Schema.Struct({ id: ServiceId, key: Schema.String }), {
  command: RemoveKey,
  args: (params) => ({ params }),
});

const Message = UiSchema.TaggedEnum({ Added: {} });

export const Keys = Html.component({
  name: "Keys",
  props: Schema.Struct({
    service: OwnServiceView,
    /** Whether the form for a new one stands in front of the page. */
    isAdding: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { keys: { query: ListKeys, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    // Goes back to the page behind the form.
    update: { Added: ($) => $.run(visit($.props.service, "access").pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { common } = messages;
      const { signIn } = texts.store;
      const { keys: own, machine } = texts.services;
      const { isAdding, service } = h.props;
      const { id } = service;
      const listed = Option.getOrNull(AsyncResult.value(h.queries.keys));
      // The plan lets nobody in by SSH.
      if (listed !== null && listed.keys === null) return h.div();
      return h.div.children(
        Part(
          h,
          {
            title: own.title,
            more: h.a
              .attrs({
                href: hrefOf(service, "access", { form: "key" }),
                "aria-label": common.about(common.new, messages.machine.sshKey),
              })
              .children(common.new),
          },
          Loaded(h, words, h.queries.keys, ({ keys }) =>
            Table(h, words, {
              rows: keys ?? [],
              key: ({ fingerprint, name }) => `${name} ${fingerprint}`,
              empty: { text: own.none, add: null },
              columns: [
                { name: machine.key.name, cell: ({ name }) => h.b(name) },
                { name: machine.key.type, cell: ({ type }) => type },
                {
                  name: machine.key.fingerprint,
                  cell: ({ fingerprint }) =>
                    Copyable(h, { key: fingerprint, props: { text: fingerprint, isName: true } }),
                },
                { name: own.added, cell: ({ addedAt }) => addedAt !== null && Day(h, words, format.dayOf(addedAt)) },
                {
                  name: null,
                  cell: ({ id: key, name }) =>
                    key !== null &&
                    RemoveButton(h, {
                      key,
                      props: {
                        subject: { id, key },
                        label: common.remove,
                        look: "text",
                        object: name,
                        doubt: { question: own.removal(name), consequence: own.lost },
                        success: own.removed,
                      },
                    }),
                },
              ],
            }),
          ),
        ),
        Front(h, {
          props: { title: isAdding ? own.create : null, name: "form" },
          slots: {
            form:
              isAdding &&
              KeyForm(h, {
                props: { subject: id, initial: { name: "", key: "" }, success: own.done },
                onEmit: { Sent: () => Message.Added() },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    h.div
                      .class("code")
                      .children(
                        fields.text(fields.cell("key"), { label: signIn.publicKey, hint: signIn.publicKeyHint }),
                      ),
                    fields.text(fields.cell("name"), { label: machine.key.name }),
                    fields.submit(common.add),
                  );
                },
              }),
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ListKeys.layer, AddKey.layer, RemoveKey.layer]));
