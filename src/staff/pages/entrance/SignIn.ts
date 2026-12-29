import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Leave, within } from "#components/Leave";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Notice } from "#components/Show";
import { SignOut } from "#components/SignOut";
import { Unfold } from "#components/Unfold";
import { Words } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import { GetBegun } from "#entrance/Begun";
import { Elsewhere } from "#entrance/Elsewhere";
import { Or } from "#entrance/Or";
import { PasswordStep } from "#entrance/PasswordStep";
import { SecondStep } from "#entrance/SecondStep";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const Message = UiSchema.TaggedEnum({ Entered: {}, SignedOut: {} });

/** Where they wanted to go. */
const onward = (next: string | undefined): string => within(next, StaffRoute.Queue.href());

export const SignIn = Html.component({
  name: "SignInPage",
  props: Schema.Struct({ route: StaffRoute.subset(["SignIn"]) }),
  model: Schema.Null,
  message: Message,
  reads: { texts: Texts, visit: Visit, words: Words },
  queries: {
    begun: {
      query: GetBegun,
      args: ({ reads: { visit } }) => (visit.session === null ? { params: { realm: "staff" } as const } : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: {
      Entered: ($) => $.run(Leave.make({ to: onward($.props.route.search.next) }).pipe(Command.asNoop)),
      SignedOut: ($) => $.run(Leave.make({ to: StaffRoute.SignIn.href() }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { services, session } = visit;
      const { search } = h.props.route;
      const { forgotten, second, signIn } = words.messages.entrance;
      const { begun } = h.queries;
      const isAsked = Option.exists(AsyncResult.value(begun), ({ _tag }) => _tag === "SecondStep");
      const props = { realm: "staff", back: null } as const;
      const demanded = Array.filter(services, (service) => service.demanded);
      const next = onward(search.next);

      const password = () =>
        PasswordStep(h, {
          props,
          // Their codes come from an authenticator only.
          onEmit: { Entered: () => Message.Entered(), CodeWanted: () => undefined },
        });

      /** For whoever has signed in with something else, and gets no further without the service of the company. */
      const held = (email: string) =>
        h.div.class("stack").children(
          Notice(h, "info", texts.entrance.demanded),
          Elsewhere(h, { props: { realm: "staff", next, services: demanded, isMain: true } }),
          h.p.class("row-apart").children(
            h.span(email),
            SignOut(h, {
              props: { subject: "staff", label: words.messages.common.signOut, look: "text" },
              onEmit: { Done: () => Message.SignedOut() },
            }),
          ),
        );
      return Page(h, {
        props: { title: isAsked ? second.title : signIn.title },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            h.p.class("whose").children(visit.site.companyName),
            session !== null
              ? held(session.email)
              : Loaded(h, words, begun, (now) =>
                  now._tag === "SecondStep"
                    ? SecondStep(h, {
                        props: { ...props, asked: now, lost: StaffRoute.Recover.href({ search }) },
                        onEmit: { Entered: () => Message.Entered() },
                      })
                    : h.div.class("stack").children(
                        Array.isReadonlyArrayNonEmpty(services) &&
                          Elsewhere(h, {
                            props: {
                              realm: "staff",
                              next,
                              services,
                              isMain: Array.isReadonlyArrayNonEmpty(demanded),
                            },
                          }),
                        // While the service is demanded, only few go another way.
                        Array.isReadonlyArrayNonEmpty(demanded)
                          ? Unfold(h, signIn.withPassword, password())
                          : h.div
                              .class("stack")
                              .children(Array.isReadonlyArrayNonEmpty(services) && Or(h, words), password()),
                        h.p
                          .class("row-apart")
                          .children(
                            visit.site.staffReset &&
                              h.a.attr("href", StaffRoute.Recover.href({ search })).children(forgotten.title),
                            h.a
                              .attrs({ href: CustomerRoute.SignIn.href(), rel: "external" })
                              .children(signIn.customers),
                          ),
                      ),
                ),
          ),
      });
    },
  })
  .pipe(Component.provide(GetBegun.layer));
