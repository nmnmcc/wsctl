/** The dialog in which whoever is signed in shows again that it is them. It stands in front of every page. */
import { Array, DateTime, Effect, Redacted, Schema, Stream } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Command, Component, Subscription, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton } from "#components/Button";
import { Confirmer } from "#components/Confirming";
import { Dialog } from "#components/Dialog";
import { explain, Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { AskAgain } from "#components/Leave";
import { Purpose, Pursuit } from "#components/Purpose";
import { shared, SharedClient } from "#components/SharedClient";
import { Facts } from "#components/Show";
import { SignOut } from "#components/SignOut";
import { failed, idle, Outcome, pending, Submission, Wrong } from "#components/Submission";
import { Words } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import { Realm } from "#domain/Access";
import { ConfirmationAnswer } from "#domain/Credentials";
import { ModuleName } from "#domain/Modules";
import { PasskeyRequest } from "#domain/Passkeys";
import { Password, RecoveryCode, TotpCode } from "#domain/Password";
import { ServiceCode } from "#domain/SecondSteps";
import { moduleName } from "#localization/Cells";
import { StaffRoute } from "#staff/routes";

import { Or } from "./Or.ts";
import { showPasskey } from "./Passkeys.ts";
import { isSpent, SendAgain, SentCode } from "./SentCode.ts";
import { firstTyped, othersTyped, Typed, typedLabel, visited } from "./Typed.ts";

/** Nothing on the page changes by it. Without anything to show, the server says what it takes. */
class Show extends UiHttpApi.CommandService<Show>()("entrance/Show", {
  ...shared,
  group: "entrance",
  endpoint: "confirm",
}) {}

class ShowPasskey extends Command.Service<ShowPasskey>()("entrance/ShowPasskeyAgain", {
  args: { realm: Realm, request: PasskeyRequest },
  success: Schema.toType(ConfirmationAnswer),
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { entrance } = yield* SharedClient;
      return ({ realm, request }) =>
        Effect.gen(function* () {
          const passkey = yield* showPasskey(request);
          return yield* entrance.confirm({ params: { realm }, payload: { passkey } });
        }).pipe(HttpApiClientError.wrap);
    }),
  );
}

class Settle extends Command.Service<Settle>()("entrance/Settle", { args: { isConfirmed: Schema.Boolean } }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Confirmer,
      ({ settle }) =>
        ({ isConfirmed }) =>
          settle(isConfirmed),
    ),
  );
}

const PasswordForm = Form.about("ConfirmingPassword", Realm, {
  input: Schema.Struct({ password: Password }),
  command: Show,
  args: (payload, realm) => ({ params: { realm }, payload }),
  isFleeting: true,
});
const DigitsForm = Form.about("ConfirmingCode", Realm, {
  input: Schema.Struct({ code: TotpCode }),
  command: Show,
  args: (payload, realm) => ({ params: { realm }, payload }),
  isFleeting: true,
});
const RecoveryForm = Form.about("ConfirmingRecovery", Realm, {
  input: Schema.Struct({ code: RecoveryCode }),
  command: Show,
  args: (payload, realm) => ({ params: { realm }, payload }),
  isFleeting: true,
});

const ServiceForm = Form.about("ConfirmingServiceCode", Schema.Struct({ realm: Realm, service: ModuleName }), {
  input: Schema.Struct({ code: ServiceCode }),
  command: Show,
  args: ({ code }, { realm, service }) => ({ params: { realm }, payload: { atService: { service, code } } }),
  isFleeting: true,
});

const Question = ConfirmationAnswer;
const Message = UiSchema.TaggedEnum({
  Asked: {},
  Answered: { answer: Schema.toType(Question) },
  /** They may have shown it at the service meanwhile, in another window. */
  Looked: {},
  /** Nothing has come of it yet, or the network is gone for a moment. */
  Waited: {},
  PasskeyWanted: { request: PasskeyRequest },
  Turned: { to: Typed },
  /** The code has not come. */
  CodeWanted: {},
  CodeFailed: { failure: Failure },
  Failed: { failure: Failure },
  Closed: {},
  SignedOut: {},
});

const none = Redacted.make("");

/** What they can show as their second step. */
const stepsIn = ({ passkey, ...steps }: typeof ConfirmationAnswer.cases.SecondStep.Type) => ({
  ...steps,
  hasPasskeys: passkey !== null,
});

export const Confirm = Html.component({
  name: "Confirm",
  props: Schema.Struct({ realm: Realm }),
  model: Schema.Struct({
    /** What can be shown. It stays while the dialog closes. */
    question: Schema.NullOr(Schema.toType(Question)),
    isOpen: Schema.Boolean,
    /** What they confirm. What they show here is not that. */
    purpose: Pursuit,
    /** Which code of their second step they type, if any. */
    typed: Schema.NullOr(Typed),
    /** How far it is with the passkey. */
    passkey: Submission,
    /** How far it is with another code. */
    another: Submission,
  }),
  message: Message,
  reads: { words: Words, purpose: Purpose },
})
  .make({
    init: () => ({
      question: null,
      isOpen: false,
      purpose: { operation: null, object: null },
      typed: null,
      passkey: idle,
      another: idle,
    }),
    update: ($, message) => {
      const settling = (isConfirmed: boolean) =>
        $.set({ ...$.model, isOpen: false }).run(Settle.make({ isConfirmed }).pipe(Command.asNoop));
      const { realm } = $.props;
      return Message.match(message, {
        Asked: () =>
          $.set({ ...$.model, purpose: $.reads.purpose.pursued }).run(
            Show.make({ params: { realm }, payload: {} }).pipe(
              Command.match({
                onSuccess: (answer) => Message.Answered({ answer }),
                // Whoever waits is told of what they wanted to do, and not of this.
                onFailure: () => Message.Closed(),
              }),
            ),
          ),
        Answered: ({ answer }) =>
          answer._tag === "Confirmed"
            ? settling(true)
            : {
                ...$.model,
                question: answer,
                isOpen: true,
                typed: answer._tag === "SecondStep" ? firstTyped(stepsIn(answer)) : null,
                passkey: idle,
                another: idle,
              },
        Looked: () =>
          $.run(
            Show.make({ params: { realm }, payload: {} }).pipe(
              Command.match({
                onSuccess: (answer) => (answer._tag === "Confirmed" ? Message.Answered({ answer }) : Message.Waited()),
                onFailure: () => Message.Waited(),
              }),
            ),
          ),
        Waited: () => $.model,
        PasskeyWanted: ({ request }) =>
          $.model.passkey._tag === "Pending"
            ? $.model
            : $.set({ ...$.model, passkey: pending }).run(
                ShowPasskey.make({ realm, request }).pipe(
                  Command.match({
                    onSuccess: (answer) => Message.Answered({ answer }),
                    onFailure: (failure) => Message.Failed({ failure }),
                  }),
                ),
              ),
        Turned: ({ to }) => ({ ...$.model, typed: to }),
        CodeWanted: () =>
          $.set({ ...$.model, another: pending }).run(
            Show.make({ params: { realm }, payload: { another: true } }).pipe(
              Command.match({
                onSuccess: (answer) => Message.Answered({ answer }),
                onFailure: (failure) => Message.CodeFailed({ failure }),
              }),
            ),
          ),
        CodeFailed: ({ failure }) => ({ ...$.model, another: failed(failure) }),
        Failed: ({ failure }) => ({ ...$.model, passkey: failed(failure) }),
        Closed: () => settling(false),
        // The server then has them sign in, and leads them back to this page.
        SignedOut: () => $.run(AskAgain.make().pipe(Command.asNoop)),
      });
    },
    subscriptions: ({ model: { isOpen, question } }) => [
      isOpen &&
        (question?._tag === "Elsewhere" ||
          (question?._tag === "SecondStep" && Array.isReadonlyArrayNonEmpty(visited(stepsIn(question))))) &&
        Subscription.make("looking", Stream.tick("2 seconds").pipe(Stream.map(() => Message.Looked()))),
      Subscription.make(
        "asked",
        Stream.unwrap(
          Effect.map(Confirmer, ({ isAsked }) =>
            isAsked.pipe(
              Stream.filter((asked) => asked),
              Stream.map(() => Message.Asked()),
            ),
          ),
        ),
      ),
    ],
    view: (h, { another, isOpen, passkey, purpose, question, typed }) => {
      const { words } = h.reads;
      const { realm } = h.props;
      const { confirm: own, elsewhere, second, signIn } = words.messages.entrance;

      const back = Button(h, { label: words.messages.common.cancel, onPress: Message.Closed() });
      const { SecondStepAt, SignInWith } = realm === "staff" ? StaffRoute : CustomerRoute;
      // The page stays as it is meanwhile, with all that was typed.
      const inOtherWindow = { target: "_blank", rel: "external" };

      const shown = ConfirmationAnswer.match({
        Confirmed: () => null,
        Nothing: () =>
          h.div
            .class("finish")
            .children(
              SignOut(h, { props: { subject: realm, label: own.again }, onEmit: { Done: () => Message.SignedOut() } }),
              back,
            ),
        Password: () =>
          PasswordForm(h, {
            props: { subject: realm, success: null, initial: { password: none } },
            onEmit: { Sent: ({ result }) => Message.Answered({ answer: result }) },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                fields.password(fields.cell("password"), {
                  label: signIn.password,
                  autocomplete: "current-password",
                }),
                fields.end(own.confirm, back),
              );
            },
          }),
        Code: ({ sentAt, ...sent }) => {
          const again = { isBusy: another._tag === "Pending", onPress: Message.CodeWanted() };
          return h.div.class("stack").children(
            DigitsForm(h, {
              // One that was sent again is another one.
              key: `${DateTime.toEpochMillis(sentAt)}`,
              props: { subject: realm, success: null, initial: { code: none } },
              onEmit: { Sent: ({ result }) => Message.Answered({ answer: result }) },
              view: (form) => {
                const { submission } = form;
                if (submission._tag === "Failed" && isSpent(submission.failure)) {
                  return h.div
                    .class("stack")
                    .children(
                      Wrong(h, explain(submission.failure, words)),
                      h.div.class("finish").children(SendAgain(h, words, "main", again), back),
                    );
                }
                const fields = Fields.of(h, words, form);
                return h.div
                  .class("stack")
                  .children(
                    fields.form(
                      fields.digits(fields.cell("code"), { label: signIn.mailCode, isNamed: true }),
                      fields.end(own.confirm, back),
                    ),
                    SentCode(h, words, { ...sent, sentAt }, again),
                  );
              },
            }),
            Outcome(h, words, another),
          );
        },
        Elsewhere: ({ name, slug }) =>
          h.div.class("finish").children(
            LinkButton(h, {
              label: elsewhere.show(name),
              look: "main",
              href: SignInWith.href({ params: { slug }, search: { do: "confirm" } }),
            }).attrs(inOtherWindow),
            back,
          ),
        SecondStep: (answer) => {
          const asked = stepsIn(answer);
          const { passkey: request } = answer;
          const others = Array.map(othersTyped(asked, typed), (to) => {
            const label = typedLabel(words, to);
            return h.div(Button(h, { label, look: "text", onPress: Message.Turned({ to }) })).key(label);
          });
          const initial = { code: none };
          const onEmit = {
            Sent: ({ result }: { readonly result: ConfirmationAnswer }) => Message.Answered({ answer: result }),
          };
          const typing = Typed.match({
            Authenticator: () =>
              DigitsForm(h, {
                key: "authenticator",
                props: { subject: realm, success: null, initial },
                onEmit,
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    fields.digits(fields.cell("code"), { label: second.authenticator }),
                    ...others,
                    fields.end(own.confirm, back),
                  );
                },
              }),
            Service: ({ service }) =>
              ServiceForm(h, {
                key: service,
                props: { subject: { realm, service }, success: null, initial },
                onEmit,
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    fields.password(fields.cell("code"), {
                      label: typedLabel(words, Typed.cases.Service.make({ service })),
                      autocomplete: "one-time-code",
                    }),
                    ...others,
                    fields.end(own.confirm, back),
                  );
                },
              }),
            Recovery: () =>
              RecoveryForm(h, {
                key: "recovery",
                props: { subject: realm, success: null, initial },
                onEmit,
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    fields.password(fields.cell("code"), { label: second.recoveryCode, autocomplete: "off" }),
                    ...others,
                    fields.end(own.confirm, back),
                  );
                },
              }),
          });
          const visits = visited(asked);
          return h.div.class("stack").children(
            request !== null &&
              h.div.class("action").children(
                Button(h, {
                  label: signIn.passkey,
                  icon: "key",
                  isBusy: passkey._tag === "Pending",
                  onPress: Message.PasskeyWanted({ request }),
                }),
                Outcome(h, words, passkey),
              ),
            ...Array.map(visits, (service) =>
              h.div.key(service).children(
                LinkButton(h, {
                  label: elsewhere.show(moduleName(service, words.naming)),
                  href: SecondStepAt.href({ params: { service }, search: { do: "confirm" } }),
                }).attrs(inOtherWindow),
              ),
            ),
            (request !== null || Array.isReadonlyArrayNonEmpty(visits)) && typed !== null && Or(h, words),
            typed === null
              ? h.div.class("stack").children(...others, h.div.class("finish").children(back))
              : typing(typed),
          );
        },
      });

      return Dialog(
        h,
        words,
        { title: own.title, isOpen, onClosed: Message.Closed() },
        h.div.class("front-body stack").children(
          Facts(h, [
            [own.operation, purpose.operation],
            [own.object, purpose.object],
            [own.sentTo, question?._tag === "Code" ? question.email : null],
          ]),
          question?._tag === "Nothing" && h.p(own.nothing),
          question !== null && isOpen && shown(question),
        ),
      );
    },
  })
  .pipe(Component.provide([Show.layer, ShowPasskey.layer, Settle.layer]));
