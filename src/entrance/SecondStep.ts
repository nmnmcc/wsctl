/** The second step of a sign-in: a code of the authenticator, a passkey, something at a service, or a recovery code. */
import { Array, Redacted, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { failed, idle, Outcome, pending, Submission } from "#components/Submission";
import { Words } from "#components/Words";
import { Realm } from "#domain/Access";
import { BegunSignIn } from "#domain/Credentials";
import { ModuleName } from "#domain/Modules";
import { TotpCode } from "#domain/Password";
import { ServiceCode } from "#domain/SecondSteps";

import { ShowSecondStep } from "./Begun.ts";
import { Or } from "./Or.ts";
import { ProveWithPasskey } from "./Passkeys.ts";
import { RecoveryCode } from "./RecoveryCode.ts";
import { Step } from "./Step.ts";
import { firstTyped, othersTyped, Typed, typedIcon, typedLabel, visited } from "./Typed.ts";
import { VisitButton } from "./Visits.ts";
import { Whose } from "./Whose.ts";

const AuthenticatorForm = Form.about("AuthenticatorForm", Realm, {
  input: Schema.Struct({ code: TotpCode }),
  command: ShowSecondStep,
  args: (payload, realm) => ({ params: { realm }, payload }),
  isFleeting: true,
});

const ServiceForm = Form.about("ServiceCodeForm", Schema.Struct({ realm: Realm, service: ModuleName }), {
  input: Schema.Struct({ code: ServiceCode }),
  command: ShowSecondStep,
  args: ({ code }, { realm, service }) => ({ params: { realm }, payload: { atService: { service, code } } }),
  isFleeting: true,
});

const Message = UiSchema.TaggedEnum({
  PasskeyWanted: {},
  Turned: { to: Typed },
  Entered: {},
  Failed: { failure: Failure },
});

const Events = UiSchema.TaggedEnum({ Entered: {} });

const none = Redacted.make("");

export const SecondStep = Html.component({
  name: "SecondStep",
  props: Schema.Struct({
    realm: Realm,
    asked: Schema.toType(BegunSignIn.cases.SecondStep),
    /** Where the way back leads if it stands in front of a page. */
    back: Schema.NullOr(Schema.String),
    /** Where somebody finds help who has lost all of it, if there is a page for that. */
    lost: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({
    /** Which code they type, if any. */
    typed: Schema.NullOr(Typed),
    /** How far it is with the passkey. */
    passkey: Submission,
  }),
  message: Message,
  events: Events,
  reads: { words: Words },
})
  .make({
    init: ({ props: { asked } }) => ({ typed: firstTyped(asked), passkey: idle }),
    update: ($, message) =>
      Message.match(message, {
        PasskeyWanted: () =>
          $.set({ ...$.model, passkey: pending }).run(
            ProveWithPasskey.make({ realm: $.props.realm }).pipe(
              Command.match({
                onSuccess: () => Message.Entered(),
                onFailure: (failure) => Message.Failed({ failure }),
              }),
            ),
          ),
        Turned: ({ to }) => ({ typed: to, passkey: idle }),
        Entered: () => $.emit(Events.Entered()),
        Failed: ({ failure }) => ({ ...$.model, passkey: failed(failure) }),
      }),
    view: (h, { passkey, typed }) => {
      const { words } = h.reads;
      const { asked, back, lost, realm } = h.props;
      const { recover, second, signIn } = words.messages.entrance;
      const label = words.messages.common.signIn;

      const end = <M, Whole extends object>({ finish, submit }: Fields.Fields<M, Whole>) =>
        back === null ? submit(label) : finish(label, back);

      const formOf = Typed.match({
        Authenticator: () =>
          AuthenticatorForm(h, {
            key: "authenticator",
            props: { success: null, subject: realm, initial: { code: none } },
            onEmit: { Sent: () => Message.Entered() },
            view: (parts) => {
              const fields = Fields.of(h, words, parts);
              return fields.form(fields.digits(fields.cell("code"), { label: second.authenticator }), end(fields));
            },
          }),
        Service: ({ service }) =>
          ServiceForm(h, {
            key: service,
            props: { success: null, subject: { realm, service }, initial: { code: none } },
            onEmit: { Sent: () => Message.Entered() },
            view: (parts) => {
              const fields = Fields.of(h, words, parts);
              const name = typedLabel(words, Typed.cases.Service.make({ service }));
              return fields.form(
                fields.password(fields.cell("code"), { label: name, autocomplete: "one-time-code" }),
                end(fields),
              );
            },
          }),
        Recovery: () =>
          RecoveryCode(h, { key: "recovery", props: { realm, back }, onEmit: { Entered: () => Message.Entered() } }),
      });
      const hasForm = typed !== null;
      const { hasPasskeys } = asked;

      return Step(h, {
        key: typed === null ? "device" : typedLabel(words, typed),
        slots: {
          step: h.div.class("stack").children(
            Whose(h, { props: { realm, email: asked.email } }),
            hasForm && formOf(typed),
            hasForm && Or(h, words),
            Outcome(h, words, passkey),
            hasPasskeys &&
              Button(h, {
                label: signIn.passkey,
                icon: "key",
                look: hasForm ? "side" : "main",
                isBusy: passkey._tag === "Pending",
                onPress: Message.PasskeyWanted(),
              }),
            ...Array.map(visited(asked), (service, place) =>
              VisitButton(h, {
                key: `visit ${service}`,
                props: { realm, service, isMain: !hasForm && !hasPasskeys && place === 0 },
              }),
            ),
            ...Array.map(othersTyped(asked, typed), (to) => {
              const name = typedLabel(words, to);
              return Button(h, { label: name, icon: typedIcon(to), onPress: Message.Turned({ to }) }).key(name);
            }),
            lost !== null && h.p(h.a.attr("href", lost).children(recover.title)),
          ),
        },
      });
    },
  })
  .pipe(Component.provide([ShowSecondStep.layer, ProveWithPasskey.layer]));
