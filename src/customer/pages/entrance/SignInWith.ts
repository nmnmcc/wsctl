/**
 * Where another service sends back whoever signed in there. They go on if somebody has connected that account already.
 * Otherwise they connect it with the account that they have here, once they have shown that it is theirs, or make one.
 */
import { Effect, Option, Redacted, Schema } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton } from "#components/Button";
import { Segments } from "#components/Control";
import { changing } from "#components/Everything";
import { explain, Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Leave, within } from "#components/Leave";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { SharedClient } from "#components/SharedClient";
import { Facts } from "#components/Show";
import { failed, idle, Outcome, pending, Submission, Wrong } from "#components/Submission";
import { Words } from "#components/Words";
import type { BegunSignIn } from "#domain/Credentials";
import type { Newcomer as Described } from "#domain/Identities";
import { Password } from "#domain/Password";
import { Email } from "#domain/Text";
import { GetBegun } from "#entrance/Begun";
import { GetNewcomer, isUnderWay, Returned } from "#entrance/Elsewhere";
import { isOther, Steps } from "#entrance/Steps";

import { commands } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Newcomer } from "./Newcomer.ts";

class Join extends UiHttpApi.CommandService<Join>()("customer/Join", {
  ...commands,
  group: "self",
  endpoint: "joinService",
  // It leaves the page.
  invalidates: () => [],
}) {}

/** Begins to show whose the account here is. Without a password, a code goes to the address. Answers whether that was all. */
class ShowWhose extends Command.Service<ShowWhose>()("customer/ShowWhose", {
  ...changing,
  args: { email: Schema.toType(Email), password: Schema.toType(Schema.NullOr(Password)) },
  success: Schema.Boolean,
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { entrance } = yield* SharedClient;
      const params = { realm: "customer" } as const;
      return ({ email, password }) =>
        (password === null
          ? Effect.as(entrance.requestCode({ params, payload: { email, purpose: "sign_in" } }), false)
          : Effect.map(entrance.signIn({ params, payload: { email, password } }), (answer) => answer._tag === "Entered")
        ).pipe(HttpApiClientError.wrap);
    }),
  );
}

const WhoseForm = Form.make("WhoseForm", {
  input: Schema.Struct({
    email: Email,
    /** Nothing for whoever shows it with a code. */
    password: Schema.NullOr(Password),
  }),
  command: ShowWhose,
  args: (input) => input,
  isFleeting: true,
});

const { Checkout, SignIn, SignInWith: Self } = Router.navigable(CustomerRoute);

const Message = UiSchema.TaggedEnum({
  Asked: { next: Schema.String },
  Unknown: { next: Schema.String, registers: Schema.Boolean },
  Picked: { whose: Schema.Literals(["existing", "new"]) },
  /** They have shown who they are here, whichever way. */
  Entered: {},
  Left: { to: Schema.String },
  Failed: { failure: Failure },
});

/** The page there is loaded anew, and knows who they are. */
const leave = (to: string) => Leave.make({ to: within(to, CustomerRoute.Home.href()) }).pipe(Command.asNoop);

export const SignInWith = Html.component({
  name: "SignInWith",
  props: Schema.Struct({ route: CustomerRoute.subset(["SignInWith"]) }),
  model: Schema.Struct({
    /** Whether they have shown who they are here, which the page does not learn otherwise until it is loaded anew. */
    isKnown: Schema.Boolean,
    /** How far it is with connecting. */
    progress: Submission,
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    newcomer: {
      query: GetNewcomer,
      args: ({ props: { route } }) =>
        isUnderWay(route.search) ? undefined : { params: { realm: "customer" } as const },
    },
    begun: {
      query: GetBegun,
      args: ({ props: { route }, reads: { visit } }) =>
        !isUnderWay(route.search) && visit.person === null ? { params: { realm: "customer" } as const } : undefined,
    },
  },
})
  .make({
    init: () => ({ isKnown: false, progress: idle }),
    update: {
      Asked: ($, { next }) => $.run(SignIn.replace({ search: { next } }).pipe(Command.asNoop)),
      // Who orders makes the account with the order, and finds the way back to this page there.
      Unknown: ($, { next, registers }) =>
        $.run(
          (next === CustomerRoute.Checkout.href() && registers
            ? Checkout.replace({ search: { with: "elsewhere" } })
            : Self.replace({ params: $.props.route.params })
          ).pipe(Command.asNoop),
        ),
      Picked: ($, { whose }) => {
        const { params } = $.props.route;
        return $.run(Self.replace({ params, search: whose === "new" ? { do: "register" } : {} }).pipe(Command.asNoop));
      },
      Entered: ($) =>
        $.set({ isKnown: true, progress: pending }).run(
          Join.make({}).pipe(
            Command.match({
              onSuccess: ({ next }) => Message.Left({ to: next }),
              onFailure: (failure) => Message.Failed({ failure }),
            }),
          ),
        ),
      Left: ($, { to }) => $.run(leave(to)),
      Failed: ($, { failure }) => ({ ...$.model, progress: failed(failure) }),
    },
    view: (h, { isKnown, progress }) => {
      const { texts, visit, words } = h.reads;
      const { common, entrance } = words.messages;
      const { elsewhere: there, security, signIn } = entrance;
      const { profile } = texts.account;
      const own = texts.entrance.elsewhere;
      const { params, search } = h.props.route;
      const { begun, newcomer } = h.queries;
      const again = LinkButton(h, { label: common.signIn, look: "main", href: CustomerRoute.SignIn.href() });

      /** Which account there it is. */
      const told = ({ email, name }: Pick<Described, "email" | "name">) =>
        Facts(h, [
          [profile.name, name],
          [signIn.email, email],
        ]);

      /** For whoever is signed in, or is since a moment ago. */
      const connecting = () =>
        h.div.class("stack").children(
          visit.person !== null && Facts(h, [[there.account, visit.person.email]]),
          Outcome(h, words, progress),
          h.div.class("finish").children(
            Button(h, {
              label: security.services.connect,
              look: "main",
              isBusy: progress._tag === "Pending",
              onPress: Message.Entered(),
            }),
            Button(h, { label: common.cancel, onPress: Message.Left({ to: CustomerRoute.Home.href() }) }),
          ),
        );

      const existing = (email: string) =>
        WhoseForm(h, {
          props: { success: null, subject: null, initial: { email, password: null } },
          // What comes next otherwise is known to the server, and is shown in place of this.
          onEmit: { Sent: ({ result }) => (result ? Message.Entered() : undefined) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const password = fields.cell("password");
            return fields.form(
              fields.text(fields.cell("email"), { label: own.email, type: "email", autocomplete: "username" }),
              fields.segments(
                {
                  path: "way",
                  value: password.value === null ? "code" : "password",
                  set: (way) => password.set(way === "code" ? null : Redacted.make("")),
                },
                {
                  label: own.proof,
                  options: [
                    { value: "code", label: signIn.mailCode },
                    { value: "password", label: signIn.password },
                  ],
                },
              ),
              password.value !== null &&
                fields.password(
                  { ...password, value: password.value },
                  { label: signIn.password, autocomplete: "current-password" },
                ),
              fields.finish(security.services.connect, CustomerRoute.SignIn.href()),
            );
          },
        });

      const choosing = (now: BegunSignIn, { email, name, registers }: Described) => {
        const isNew = registers && search.do === "register";
        const purpose = isNew ? "account" : "sign_in";
        const steps = () =>
          Steps(h, now, {
            purpose,
            email: email ?? "",
            back: CustomerRoute.SignIn.href(),
            lost: CustomerRoute.Recover.href({ search: { next: CustomerRoute.SignInWith.href({ params }) } }),
            company: visit.site.companyName,
            entered: Message.Entered(),
          });
        // The form for a new account begins with what the service has told of them, and shows all of it.
        const isFillingIn = isNew && now._tag === "NewAccount";
        return isOther(now, purpose)
          ? h.div.class("stack").children(
              !isFillingIn && told({ email, name }),
              registers &&
                h.div.class("field").children(
                  h.span.class("field-label").children(there.account),
                  Segments(h, {
                    label: there.account,
                    name: "whose",
                    value: isNew ? "new" : "existing",
                    options: [
                      { value: "existing", label: there.existing },
                      { value: "new", label: own.new },
                    ],
                    onPick: (whose) => Message.Picked({ whose }),
                  }),
                ),
              isFillingIn
                ? Newcomer(h, {
                    props: { name, email: now.email },
                    onEmit: { Arrived: ({ next }) => Message.Left({ to: next }) },
                  })
                : isNew
                  ? steps()
                  : existing(email ?? ""),
              !registers &&
                visit.site.registration !== "closed" &&
                h.p(h.a.attr("href", CustomerRoute.Register.href()).children(signIn.register)),
            )
          : steps();
      };

      const body = () => {
        const { code, error, state } = search;
        if (isUnderWay(search)) {
          return Returned(h, {
            props: {
              realm: "customer",
              slug: params.slug,
              ...(code !== undefined && { code }),
              ...(error !== undefined && { error }),
              ...(state !== undefined && { state }),
              again: CustomerRoute.SignIn.href(),
            },
            onEmit: {
              Left: ({ to }) => Message.Left({ to }),
              Asked: ({ next }) => Message.Asked({ next }),
              Unknown: ({ next, registers }) => Message.Unknown({ next, registers }),
            },
          });
        }
        return Option.match(AsyncResult.error(newcomer), {
          // It took them too long, or they came here by hand.
          onSome: (failure) => h.div.class("stack").children(Wrong(h, explain(failure, words)), again),
          onNone: () =>
            Loaded(h, words, newcomer, (described) =>
              isKnown || visit.person !== null
                ? h.div.class("stack").children(told(described), connecting())
                : Loaded(h, words, begun, (now) => choosing(now, described)),
            ),
        });
      };

      return Page(h, {
        props: {
          title: Option.match(AsyncResult.value(newcomer), {
            onNone: () => texts.titles.SignInWith,
            onSome: ({ provider }) => there.connect(provider),
          }),
        },
        view: (page) => h.section.class("stack").children(page.title(h.h1), body()),
      });
    },
  })
  .pipe(Component.provide([GetBegun.layer, GetNewcomer.layer, Join.layer, ShowWhose.layer]));
