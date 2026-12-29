/**
 * Where the service of the company sends back whoever signed in there. They go on if somebody has connected that account
 * already. Otherwise they connect it once they have signed in as they did before.
 */
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton } from "#components/Button";
import { explain, Failure } from "#components/Failure";
import { Leave, within } from "#components/Leave";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Facts } from "#components/Show";
import { failed, idle, Outcome, pending, Submission, Wrong } from "#components/Submission";
import { Words } from "#components/Words";
import { GetBegun } from "#entrance/Begun";
import { GetNewcomer, isUnderWay, Returned } from "#entrance/Elsewhere";
import { PasswordStep } from "#entrance/PasswordStep";
import { SecondStep } from "#entrance/SecondStep";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class Connect extends UiHttpApi.CommandService<Connect>()("staff/Connect", {
  ...commands,
  group: "staffSignIn",
  endpoint: "joinService",
  // It leaves the page.
  invalidates: () => [],
}) {}

const { SignIn, SignInWith: Self } = Router.navigable(StaffRoute);
const realm = "staff";
const params = { realm } as const;

const Message = UiSchema.TaggedEnum({
  Asked: { next: Schema.String },
  Unknown: {},
  /** They have shown who they are here. */
  Entered: {},
  Left: { to: Schema.String },
  Failed: { failure: Failure },
});

export const SignInWith = Html.component({
  name: "StaffSignInWith",
  props: Schema.Struct({ route: StaffRoute.subset(["SignInWith"]) }),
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
      args: ({ props: { route } }) => (isUnderWay(route.search) ? undefined : { params }),
    },
    begun: {
      query: GetBegun,
      args: ({ props: { route }, reads: { visit } }) =>
        isUnderWay(route.search) || visit.session !== null ? undefined : { params },
    },
  },
})
  .make({
    init: () => ({ isKnown: false, progress: idle }),
    update: {
      Asked: ($, { next }) => $.run(SignIn.replace({ search: { next } }).pipe(Command.asNoop)),
      Unknown: ($) => $.run(Self.replace({ params: $.props.route.params }).pipe(Command.asNoop)),
      Entered: ($) =>
        $.set({ isKnown: true, progress: pending }).run(
          Connect.make({}).pipe(
            Command.match({
              onSuccess: ({ next }) => Message.Left({ to: next }),
              onFailure: (failure) => Message.Failed({ failure }),
            }),
          ),
        ),
      Left: ($, { to }) => $.run(Leave.make({ to: within(to, StaffRoute.Queue.href()) }).pipe(Command.asNoop)),
      Failed: ($, { failure }) => ({ ...$.model, progress: failed(failure) }),
    },
    view: (h, { isKnown, progress }) => {
      const { texts, visit, words } = h.reads;
      const { common, entrance } = words.messages;
      const { elsewhere: own, security, signIn } = entrance;
      const { route } = h.props;
      const { code, error, state } = route.search;
      const { begun, newcomer } = h.queries;
      const again = StaffRoute.SignIn.href();

      /** For whoever is signed in, or is since a moment ago. */
      const connecting = () =>
        h.div.class("stack").children(
          visit.session !== null && Facts(h, [[own.account, visit.session.email]]),
          Outcome(h, words, progress),
          h.div.class("finish").children(
            Button(h, {
              label: security.services.connect,
              look: "main",
              isBusy: progress._tag === "Pending",
              onPress: Message.Entered(),
            }),
            LinkButton(h, { label: common.cancel, href: again }),
          ),
        );

      const showing = (email: string | null) =>
        Loaded(h, words, begun, (now) =>
          now._tag === "SecondStep"
            ? SecondStep(h, {
                props: { realm, back: null, asked: now, lost: StaffRoute.Recover.href() },
                onEmit: { Entered: () => Message.Entered() },
              })
            : h.div.class("stack").children(
                h.h2(own.existing),
                PasswordStep(h, {
                  props: { realm, back: null, email: email ?? "" },
                  onEmit: { Entered: () => Message.Entered(), CodeWanted: () => undefined },
                }),
              ),
        );

      const body = () =>
        isUnderWay(route.search)
          ? Returned(h, {
              props: {
                realm,
                slug: route.params.slug,
                ...(code !== undefined && { code }),
                ...(error !== undefined && { error }),
                ...(state !== undefined && { state }),
                again,
              },
              onEmit: {
                Left: ({ to }) => Message.Left({ to }),
                Asked: ({ next }) => Message.Asked({ next }),
                Unknown: () => Message.Unknown(),
              },
            })
          : Option.match(AsyncResult.error(newcomer), {
              // It took them too long, or they came here by hand.
              onSome: (failure) =>
                h.div
                  .class("stack")
                  .children(
                    Wrong(h, explain(failure, words)),
                    LinkButton(h, { label: common.signIn, look: "main", href: again }),
                  ),
              onNone: () =>
                Loaded(h, words, newcomer, ({ email, name }) =>
                  h.div.class("stack").children(
                    Facts(h, [
                      [texts.profile.own.name, name],
                      [signIn.email, email],
                    ]),
                    isKnown || visit.session !== null ? connecting() : showing(email),
                  ),
                ),
            });

      return Page(h, {
        props: {
          title: Option.match(AsyncResult.value(newcomer), {
            onNone: () => texts.titles.SignInWith,
            onSome: ({ provider }) => own.connect(provider),
          }),
        },
        view: (page) =>
          h.section
            .class("stack")
            .children(page.title(h.h1), h.p.class("whose").children(visit.site.companyName), body()),
      });
    },
  })
  .pipe(Component.provide([Connect.layer, GetBegun.layer, GetNewcomer.layer]));
