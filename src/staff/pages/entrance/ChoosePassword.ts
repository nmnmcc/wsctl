/**
 * Where the link from a mail leads for one of the staff. Somebody new accepts the account that a colleague has made for
 * them, and says with what they sign in. Everybody else chooses a new password.
 */
import { Array, Effect, Option, Redacted, Schema } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Leave } from "#components/Leave";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { shared, SharedClient } from "#components/SharedClient";
import { Facts, Moment, Notice } from "#components/Show";
import { Words } from "#components/Words";
import { LinkToken, SignInAnswer, type StaffLink } from "#domain/Credentials";
import { Language } from "#domain/Language";
import { NewPassword as Password, RecoveryCodes } from "#domain/Password";
import { Line, Slug } from "#domain/Text";
import { FreshCodes } from "#entrance/FreshCodes";
import { NewPassword } from "#entrance/NewPassword";
import { makePasskey } from "#entrance/Passkeys";
import { Step } from "#entrance/Step";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetLink extends UiHttpApi.QueryService<GetLink>()("staff/StaffLink", {
  ...shared,
  group: "entrance",
  endpoint: "staffLink",
  // Only the page itself uses the link, and goes away then.
  staleTime: "Infinity",
}) {}

/** With what somebody new signs in: a password, a passkey that their device makes, or the service of the company. */
const Way = Schema.TaggedUnion({ Password: { password: Password }, Passkey: {}, Service: { slug: Slug } });

/** Accepts the account, or answers where the browser goes to do that with the account at the service. */
class Join extends Command.Service<Join>()("staff/Join", {
  args: { token: LinkToken, name: Line, language: Language, way: Schema.toType(Way) },
  success: Schema.TaggedUnion({ Joined: { codes: RecoveryCodes }, Away: { url: Schema.String } }),
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { elsewhere, entrance } = yield* SharedClient;
      return ({ token, way, ...said }) =>
        Effect.gen(function* () {
          if (way._tag === "Service") {
            const params = { realm: "staff", slug: way.slug } as const;
            const { url } = yield* elsewhere.setOutToJoin({ params, payload: { ...said, token } });
            return { _tag: "Away", url } as const;
          }
          const key =
            way._tag === "Password"
              ? { password: way.password }
              : { passkey: yield* makePasskey(yield* entrance.proposeColleaguePasskey({ payload: { token } })) };
          return { _tag: "Joined", codes: yield* entrance.join({ payload: { ...said, token, key } }) } as const;
        }).pipe(HttpApiClientError.wrap);
    }),
  );
}

type WayCode = typeof Way.Encoded;
/** The services stand beside what everybody has. Their names in addresses have no capitals. */
const wayOf = (picked: string): WayCode =>
  picked === "Passkey"
    ? { _tag: "Passkey" }
    : picked === "Password"
      ? { _tag: "Password", password: Redacted.make("") }
      : { _tag: "Service", slug: picked };

const JoinForm = Form.about("JoinForm", LinkToken, {
  input: Schema.Struct({ name: Line, language: Language, way: Way }),
  command: Join,
  args: (input, token) => ({ ...input, token }),
});

const Message = UiSchema.TaggedEnum({
  Joined: { codes: RecoveryCodes, email: Schema.String },
  Away: { url: Schema.String },
  Chosen: { answer: Schema.toType(SignInAnswer) },
  Kept: {},
});

export const ChoosePassword = Html.component({
  name: "StaffPasswordPage",
  props: Schema.Struct({ route: StaffRoute.subset(["ChoosePassword"]) }),
  model: Schema.Struct({
    /** The recovery codes of the account that was accepted, until they are kept. */
    fresh: Schema.NullOr(Schema.Struct({ codes: RecoveryCodes, email: Schema.String })),
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    link: {
      query: GetLink,
      args: ({ props: { route } }) => ({ query: { token: Redacted.make(route.params.token) } }),
    },
  },
})
  .make({
    init: () => ({ fresh: null }),
    update: ($, message) => {
      const leaveTo = (next: "Queue" | "SignIn") =>
        $.run(Leave.make({ to: StaffRoute[next].href() }).pipe(Command.asNoop));
      return Message.match(message, {
        Joined: ({ codes, email }) =>
          Array.isReadonlyArrayNonEmpty(codes) ? { fresh: { codes, email } } : leaveTo("Queue"),
        Away: ({ url }) => $.run(Leave.make({ to: url }).pipe(Command.asNoop)),
        // They are in, or go on with the second step.
        Chosen: ({ answer }) => leaveTo(answer._tag === "Entered" ? "Queue" : "SignIn"),
        Kept: () => leaveTo("Queue"),
      });
    },
    view: (h, { fresh }) => {
      const { texts, visit, words } = h.reads;
      const { choose, security, signIn } = words.messages.entrance;
      const { joining: own } = texts.entrance;
      const { companyName } = visit.site;
      const token = Redacted.make(h.props.route.params.token);
      const { link } = h.queries;
      // Whoever has to come from the service of the company in the end begins there.
      const demanded = Array.findFirst(visit.services, (service) => service.demanded);
      const first = wayOf(
        Option.match(demanded, {
          onNone: () => (words.knowsPasskeys ? "Passkey" : "Password"),
          onSome: ({ slug }) => slug,
        }),
      );
      const isNew = Option.exists(AsyncResult.value(link), (found) => found?._tag === "Invitation");

      const accepting = ({
        email,
        expiresAt,
        madeBy,
        name,
        needsSecondStep,
        role,
      }: Extract<StaffLink, { readonly _tag: "Invitation" }>) =>
        h.div.class("stack").children(
          Facts(h, [
            [own.madeBy, madeBy],
            [own.role, role],
            [signIn.email, email],
            [own.until, Moment(h, words, expiresAt)],
          ]),
          JoinForm(h, {
            props: {
              success: null,
              subject: token,
              // Until somebody says what they are called, they are listed by their address.
              initial: { name: name === email ? "" : name, language: words.language, way: first },
            },
            onEmit: {
              Sent: ({ result }) =>
                result._tag === "Away" ? Message.Away(result) : Message.Joined({ codes: result.codes, email }),
            },
            view: (form) => {
              const fields = Fields.of(h, words, form, "rows");
              const way = fields.cell("way");
              const chosen = way.value;
              return fields.form(
                fields.text(fields.cell("name"), { label: texts.profile.own.name, autocomplete: "name" }),
                fields.segments(
                  {
                    path: way.path,
                    value: chosen._tag === "Service" ? chosen.slug : chosen._tag,
                    set: (next) => way.set(wayOf(next)),
                  },
                  {
                    label: security.ways.title,
                    options: [
                      ...Array.map(visit.services, (service) => ({ value: service.slug, label: service.name })),
                      ...(words.knowsPasskeys ? [{ value: "Passkey", label: signIn.passkey }] : []),
                      { value: "Password", label: needsSecondStep ? own.withAuthenticator : signIn.password },
                    ],
                  },
                ),
                chosen._tag === "Password" &&
                  fields.newPassword(
                    {
                      path: `${way.path}.password`,
                      value: chosen.password,
                      set: (password) => way.set({ ...chosen, password }),
                    },
                    signIn.password,
                  ),
                fields.submit(own.accept),
              );
            },
          }),
        );

      const title = fresh !== null ? security.codes.title : isNew ? texts.titles.ChoosePassword : choose.title;
      return Page(h, {
        props: { title, isPrivate: true },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            h.p.class("whose").children(companyName),
            fresh !== null
              ? Step(h, {
                  slots: {
                    step: FreshCodes(h, {
                      props: { ...fresh, company: companyName, instead: null, isBusy: false },
                      onEmit: { Kept: () => Message.Kept() },
                    }),
                  },
                })
              : Loaded(h, words, link, (found) =>
                  found === null
                    ? h.div
                        .class("stack")
                        .children(
                          Notice(h, "bad", words.messages.rule.link_expired),
                          LinkButton(h, { label: texts.titles.Recover, look: "main", href: StaffRoute.Recover.href() }),
                        )
                    : found._tag === "Invitation"
                      ? accepting(found)
                      : NewPassword(h, {
                          props: { choice: found, token, back: null, company: companyName },
                          onEmit: { Chosen: ({ answer }) => Message.Chosen({ answer }) },
                        }),
                ),
          ),
      });
    },
  })
  .pipe(Component.provide([GetLink.layer, Join.layer]));
