/** One more program in which people can sign in with their sign-in here. */
import { Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import * as Form from "#components/Form";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Words } from "#components/Words";
import { AddedApplication, ApplicationInput } from "#domain/Applications";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import {
  ApplicationInputs,
  discoveryIn,
  membersLayers,
  membersOf,
  membersQueries,
  type Values,
} from "./ApplicationParts.ts";
import { FreshSecret } from "./SecretParts.ts";

class AddApplication extends UiHttpApi.CommandService<AddApplication>()("staff/AddApplication", {
  ...commands,
  group: "applications",
  endpoint: "add",
}) {}

const AddForm = Form.make("AddForm", {
  input: ApplicationInput,
  command: AddApplication,
  args: (payload) => ({ payload }),
  isOnceOnly: true,
});

const blank: Values = {
  name: "",
  address: "",
  returnAddresses: [],
  signOutAddresses: [],
  noticeAddress: null,
  keepsSecret: true,
  groups: [],
};

const Message = UiSchema.TaggedEnum({ Added: { made: AddedApplication } });

export const NewApplication = Html.component({
  name: "NewApplication",
  props: Schema.Struct({ route: StaffRoute.subset(["NewApplication"]) }),
  /** The secret keeps the whole model out of what the browser remembers. */
  model: Schema.Struct({ made: Schema.NullOr(AddedApplication) }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: membersQueries,
})
  .make({
    init: () => ({ made: null }),
    update: { Added: (_, { made }) => ({ made }) },
    view: (h, { made }) => {
      const { texts, visit, words } = h.reads;
      const { connections, hooks, setup, titles } = texts;
      const own = setup.applications;
      const { choices, groups, products } = h.queries;
      const members = membersOf({ choices, groups, products });
      return Page(h, {
        props: { title: titles.NewApplication },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            made === null
              ? AddForm(h, {
                  props: { subject: null, initial: blank },
                  onEmit: { Sent: ({ result }) => Message.Added({ made: result }) },
                  view: (form) => ApplicationInputs(h, words, texts, form, members, StaffRoute.NewConnection.href()),
                })
              : h.div.class("card").children(
                  FreshSecret(h, texts, {
                    name: connections.shared.client,
                    secret: made.secret,
                    beside: [
                      [own.discovery, discoveryIn(visit.site)],
                      [own.clientId, made.clientId],
                    ],
                    next: h.div(
                      LinkButton(h, {
                        label: hooks.onward,
                        href: StaffRoute.Application.href({ params: { id: made.clientId } }),
                      }),
                    ),
                  }),
                ),
          ),
      });
    },
  })
  .pipe(Component.provide([AddApplication.layer, ...membersLayers]));
