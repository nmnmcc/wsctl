/** A new key for a program of somebody who gets into an account. It is shown once, with a call that tries it. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { PermissionBoxes } from "#components/Contact";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { FreshKey } from "#components/FreshKey";
import { blankKey, KeyFields } from "#components/Keys";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import { ApiKeySecret, CustomerKeyInput, CustomerKeyPermission } from "#domain/Keys";

import { commands } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { group, keyPlaces, watching } from "./Keys.ts";

class AddKey extends UiHttpApi.CommandService<AddKey>()("customer/AddKey", { ...commands, group, endpoint: "add" }) {}

const AddForm = Form.make("AddForm", {
  input: CustomerKeyInput,
  command: AddKey,
  args: (payload) => ({ payload }),
  isOnceOnly: true,
});

const { OwnKey: address } = Router.navigable(CustomerRoute);

const Message = UiSchema.TaggedEnum({ Added: { secret: ApiKeySecret }, Kept: {} });

export const NewKey = Html.component({
  name: "NewKey",
  props: Schema.Struct({ route: CustomerRoute.subset(["NewKey"]) }),
  /** The new key is a secret, which keeps the whole model out of what the browser remembers. */
  model: Schema.Struct({ fresh: Schema.NullOr(ApiKeySecret) }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ fresh: null }),
    update: {
      Added: (_, { secret }) => ({ fresh: secret }),
      Kept: ($) =>
        $.model.fresh === null
          ? $.model
          : $.run(address.push({ params: { id: $.model.fresh.id } }).pipe(Command.asNoop)),
    },
    view: (h, { fresh }) => {
      const {
        texts: { titles },
        visit: { session, site },
        words,
      } = h.reads;
      const { keys: own } = words.messages;
      const all = CustomerKeyPermission.literals;

      const form = AddForm(h, {
        props: { success: null, subject: null, initial: { ...blankKey, permissions: [], mayChange: false } },
        onEmit: { Sent: ({ result }) => Message.Added({ secret: result }) },
        view: (sent) => {
          const fields = Fields.of(h, words, sent);
          const mayChange = fields.cell("mayChange");
          return fields.sheet(
            KeyFields(h, words, fields, {
              description: fields.cell("description"),
              days: fields.cell("days"),
              networks: fields.cell("networks"),
            }),
            fields.radios(
              {
                ...mayChange,
                value: mayChange.value ? "change" : "read",
                set: (chosen) => mayChange.set(chosen === "change"),
              },
              {
                label: own.access,
                options: [
                  { value: "read", label: own.readOnly },
                  { value: "change", label: own.mayChange },
                ],
              },
            ),
            PermissionBoxes(h, words, fields, fields.cell("permissions"), {
              all,
              offered: Array.filter(all, (each) => session !== null && mayAccess(session, each)),
            }),
            fields.finish(own.create, CustomerRoute.OwnKeys.href()),
          );
        },
      });

      return Page(h, {
        props: { title: titles.NewKey },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            fresh === null
              ? form
              : FreshKey(h, {
                  props: { secret: fresh, places: keyPlaces(site), isInFront: false },
                  onEmit: { Kept: () => Message.Kept() },
                }),
          ),
      });
    },
  })
  .pipe(Component.provide([AddKey.layer, watching]));
