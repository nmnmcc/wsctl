/**
 * Where the link leads that was sent to an address, which whoever opens it reads the mails at. That confirms the address
 * with which somebody signs in, wherever the link is opened. Others may have signed up with it, so its reader says whether
 * it was them who did. To sign in with another address than before takes whoever is signed in.
 */
import { Array, Option, Redacted, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import { Effects } from "#components/Effects";
import { changing } from "#components/Everything";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Reread } from "#components/Rereading";
import { shared } from "#components/SharedClient";
import { Facts, Moment } from "#components/Show";
import { Words } from "#components/Words";
import { type AddressAnswer, AddressProof } from "#domain/Credentials";
import { SessionId } from "#domain/Ids";

import { queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetVerificationLink extends UiHttpApi.QueryService<GetVerificationLink>()("customer/GetVerificationLink", {
  ...queries,
  ...shared,
  group: "entrance",
  endpoint: "verificationLink",
  staleTime: "Infinity",
}) {}

class Verify extends UiHttpApi.CommandService<Verify>()("customer/Verify", {
  ...changing,
  ...shared,
  group: "entrance",
  endpoint: "verifyEmail",
}) {}

/** Programs that look at every link in a mail must not confirm anything, so a button does it. */
const VerifyButton = Action.make(
  "VerifyButton",
  Schema.Struct({ token: Schema.String, known: Schema.NullOr(Schema.Array(SessionId)) }),
  { command: Verify, args: ({ known, token }) => ({ payload: { token: Redacted.make(token), known } }) },
);

const Message = UiSchema.TaggedEnum({ Verified: {} });

const isMove = (link: AddressProof): boolean => link._tag === "Moves" || link._tag === "SignInFirst";

export const VerifyEmail = Html.component({
  name: "VerifyEmail",
  props: Schema.Struct({ route: CustomerRoute.subset(["VerifyEmail"]) }),
  model: Schema.Null,
  message: Message,
  reads: { texts: Texts, visit: Visit, words: Words },
  queries: {
    link: {
      query: GetVerificationLink,
      args: ({ props: { route } }) => ({ query: { token: Redacted.make(route.params.token) } }),
    },
  },
})
  .make({
    init: () => null,
    // The other pages say as long as an address is not confirmed that it is not.
    update: { Verified: ($) => $.run(Reread.make().pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { entrance, titles } = texts;
      const { security, signIn } = messages.entrance;
      const own = entrance.verify;
      const { route } = h.props;
      const { token } = route.params;
      const known = Option.flatMap(AsyncResult.value(h.queries.link), Option.fromNullOr);

      const button = (label: string, places: AddressAnswer["known"] = null, isMain = true) =>
        VerifyButton(h, {
          key: label,
          props: { subject: { token, known: places }, label, look: isMain ? "main" : "side" },
          onEmit: { Done: () => Message.Verified() },
        });
      /** Where whoever has no session here goes on. They come back to the page if there is still something to do on it. */
      const toSignIn = (next?: string) =>
        LinkButton(h, {
          label: messages.common.signIn,
          look: "main",
          href: CustomerRoute.SignIn.href({ search: next === undefined ? {} : { next } }),
        });
      const onward =
        visit.person === null
          ? toSignIn()
          : LinkButton(h, { label: titles.Home, look: "main", href: CustomerRoute.Home.href() });

      const shown = AddressProof.match({
        Confirmed: ({ email }) =>
          h.div
            .class("stack")
            .children(
              h.p.class("notice notice-good").attr("role", "status").children(own.done),
              Facts(h, [[signIn.email, email]]),
              onward,
            ),
        Confirms: ({ email, name, places, ways }) =>
          Array.isReadonlyArrayEmpty(places) && Array.isReadonlyArrayEmpty(ways)
            ? h.div.class("stack").children(Facts(h, [[signIn.email, email]]), button(own.confirm))
            : h.div.class("stack").children(
                Facts(h, [
                  [signIn.email, email],
                  [own.name, name],
                  [
                    security.devices.title,
                    Array.isReadonlyArrayNonEmpty(places) &&
                      h.div.children(
                        ...Array.map(places, ({ createdAt, device, id, ip }) =>
                          h.div.key(id).children(`${messages.device(device)} · ${ip} · `, Moment(h, words, createdAt)),
                        ),
                      ),
                  ],
                  [security.ways.title, format.list(Array.map(ways, (way) => messages.vocabulary.signInWay[way]))],
                ]),
                h.p.class("faint").children(own.unknown),
                h.div.class("row").children(
                  button(
                    own.keep,
                    Array.map(places, ({ id }) => id),
                  ),
                  button(own.signOut, null, false),
                ),
              ),
        Moves: ({ accounts, from, returnableUntil, to }) =>
          h.div.class("stack").children(
            Facts(h, [
              [own.old, from],
              [own.next, h.strong(to)],
              [own.account, Array.join(accounts, ", ")],
            ]),
            returnableUntil !== null &&
              Effects(h, words, [
                { icon: "mail", name: own.mail, end: from },
                { icon: "undo", name: own.returnable, end: format.day(format.dayOf(returnableUntil)) },
              ]),
            button(own.replace),
            LinkButton(h, { label: messages.common.cancel, href: CustomerRoute.Security.href() }),
          ),
        SignInFirst: () =>
          h.div
            .class("stack")
            .children(h.p(own.signInFirst), toSignIn(CustomerRoute.VerifyEmail.href({ params: route.params }))),
      });

      return Page(h, {
        props: { title: Option.exists(known, isMove) ? own.change : titles.VerifyEmail, isPrivate: true },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            Loaded(h, words, h.queries.link, (link) =>
              link === null
                ? h.div
                    .class("stack")
                    .children(h.p.class("notice notice-bad").children(messages.rule.link_expired), onward)
                : shown(link),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([GetVerificationLink.layer, Verify.layer, Reread.layer]));
