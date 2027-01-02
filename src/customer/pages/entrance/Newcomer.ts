/** For whoever has come back from another service and is new here: an account, for which they sign in there from now on. */
import { Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Words } from "#components/Words";
import { Newcomer as Described } from "#domain/Identities";
import { AcceptingTerms } from "#domain/TermsOfService";

import { Agreed, Agreement, termsRead } from "../../Agreement.ts";
import { Basket } from "../../Basket.ts";
import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { AccountFields, beginningOf, Confirmed, ConsentField, OpeningInput, openingOf } from "./Opening.ts";
import { Intent, intentOf, OrderFirst } from "./OrderFirst.ts";

class RegisterNewcomer extends UiHttpApi.CommandService<RegisterNewcomer>()("customer/RegisterNewcomer", {
  ...commands,
  group: "elsewhere",
  endpoint: "register",
}) {}

const NewcomerForm = Form.about("NewcomerForm", Schema.Struct({ ...Intent.fields, ...AcceptingTerms }), {
  input: Schema.Struct({ account: OpeningInput, isAgreed: Agreed }),
  command: RegisterNewcomer,
  args: ({ account }, intent) => ({
    params: { realm: "customer" } as const,
    payload: { ...openingOf(account), ...intent },
  }),
});

const Arrived = { next: Schema.String };
const Message = UiSchema.TaggedEnum({ Arrived });
const Events = UiSchema.TaggedEnum({
  /** They have an account and are known from now on, which only a page learns that is loaded anew. */
  Arrived,
});

export const Newcomer = Html.component({
  name: "Newcomer",
  props: Schema.Struct({
    /** What the service calls them. */
    name: Schema.toType(Described.fields.name),
    /** The address that is known to be theirs. */
    email: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit, basket: Basket },
})
  .make({
    init: () => null,
    update: { Arrived: ($, { next }) => $.emit(Events.Arrived({ next })) },
    view: (h) => {
      const { basket, texts, visit, words } = h.reads;
      const { email, name } = h.props;
      const { privacyUrl, terms } = visit.frame;
      const intent = intentOf(visit, basket);
      return intent === null
        ? OrderFirst(h, texts)
        : h.div.class("stack").children(
            Confirmed(h, words, texts, email),
            NewcomerForm(h, {
              props: {
                success: null,
                subject: { ...intent, ...termsRead(visit.frame) },
                initial: { account: beginningOf(visit, name), isAgreed: terms === null },
              },
              onEmit: { Sent: ({ result }) => Message.Arrived(result) },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                return fields.form(
                  AccountFields(h, words, texts, visit, fields, fields.cell("account")),
                  Agreement(texts, fields, fields.cell("isAgreed"), { terms, privacyUrl }),
                  ConsentField(texts, words, visit, fields, fields.cell("account")),
                  fields.submit(texts.entrance.register.create),
                );
              },
            }),
          );
    },
  })
  .pipe(Component.provide(RegisterNewcomer.layer));
