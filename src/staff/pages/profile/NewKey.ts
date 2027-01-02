/** A new key for a program of an administrator. It is shown once, with a call that tries it. */
import { Array, pipe, Schema, String, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { FreshKey } from "#components/FreshKey";
import { blankKey, KeyFields } from "#components/Keys";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Words } from "#components/Words";
import { ApiKeySecret } from "#domain/Keys";
import type { Permission } from "#domain/Permission";
import { ApiKeyInput } from "#domain/Staff";

import { commands } from "../../Client.ts";
import { keyPlaces, watching } from "../../Keys.ts";
import { grantable, permissionFields } from "../../Permissions.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { group } from "./Keys.ts";

class AddKey extends UiHttpApi.CommandService<AddKey>()("staff/AddKey", { ...commands, group, endpoint: "addKey" }) {}

const AddForm = Form.make("AddForm", {
  input: ApiKeyInput,
  command: AddKey,
  args: (payload) => ({ payload }),
  isOnceOnly: true,
});

const { OwnKey: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Added: { secret: ApiKeySecret }, Kept: {} });

const blank = { ...blankKey, permissions: [] } as const;

/** What programs need for what keys are often made for. None of them changes what is there. */
const templatesFrom = (offered: ReadonlyArray<Permission>) =>
  ({
    accounting: ["customers", "billing", "catalog", ...Array.filter(offered, String.startsWith("reports."))],
    prices: ["catalog"],
    status: ["logs"],
    events: ["events.report"],
    tickets: ["support"],
  }) as const satisfies Record<string, ReadonlyArray<Permission>>;

export const NewKey = Html.component({
  name: "NewKey",
  props: Schema.Struct({ route: StaffRoute.subset(["NewKey"]) }),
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
      const { texts, visit, words } = h.reads;
      const templates = templatesFrom(grantable(words));
      const { profile, titles } = texts;
      const { keys: own } = words.messages;

      const form = AddForm(h, {
        props: { success: null, subject: null, initial: blank },
        onEmit: { Sent: ({ result }) => Message.Added({ secret: result }) },
        view: (sent) => {
          const fields = Fields.of(h, words, sent);
          return fields.sheet(
            KeyFields(h, words, fields, {
              description: fields.cell("description"),
              days: fields.cell("days"),
              networks: fields.cell("networks"),
            }),
            h.div.children(
              permissionFields(h, words, fields, texts, fields.cell("permissions"), {
                label: own.permissions,
                may: visit.may,
                everything: profile.keys.asOwner,
                templates: pipe(
                  Struct.keys(templates),
                  Array.map((name) => ({ label: profile.keys.templates[name], grants: templates[name] })),
                ),
              }),
            ),
            fields.finish(own.create, StaffRoute.OwnKeys.href()),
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
                  props: { secret: fresh, places: keyPlaces(visit.site), isInFront: false },
                  onEmit: { Kept: () => Message.Kept() },
                }),
          ),
      });
    },
  })
  .pipe(Component.provide([AddKey.layer, watching]));
