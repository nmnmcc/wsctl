/** Has everything about an account go to another address. Whoever reads the mails of an account can get into it. */
import { Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Words } from "#components/Words";
import { EmailChange } from "#domain/Credentials";
import { CustomerId } from "#domain/Ids";
import { Email } from "#domain/Text";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

class ChangeEmail extends UiHttpApi.CommandService<ChangeEmail>()("staff/ChangeCustomerEmail", {
  ...commands,
  group: "customers",
  endpoint: "changeEmail",
}) {}

const EmailForm = Form.about("EmailForm", CustomerId, {
  input: EmailChange,
  command: ChangeEmail,
  args: (payload, id) => ({ params: { id }, payload }),
  needs: "customers.access",
});

const Events = UiSchema.TaggedEnum({ Saved: {} });

export const MovingAddress = Html.component({
  name: "MovingAddress",
  props: Schema.Struct({ id: CustomerId, email: Email }),
  model: Schema.Null,
  message: Events,
  events: Events,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: ($, message) => $.emit(message),
    view: (h) => {
      const { texts, words } = h.reads;
      const { email: own } = texts.customers;
      const { email, id } = h.props;
      return EmailForm(h, {
        props: { subject: id, success: own.done, initial: { email } },
        onEmit: { Sent: () => Events.Saved() },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            fields.text(fields.cell("email"), { label: words.messages.entrance.signIn.email, type: "email" }),
            form.isChanged("email") && Effects(h, words, [{ icon: "mail", name: own.notice, end: email }]),
            fields.finish(own.save, StaffRoute.CustomerProfile.href({ params: { id } })),
          );
        },
      });
    },
  })
  .pipe(Component.provide(ChangeEmail.layer));
