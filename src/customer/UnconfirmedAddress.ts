/** Asks a person to confirm their address, and sends them the link for it once more. */
import { Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import * as Action from "#components/Action";
import { Icon } from "#components/Icon";
import { Reread } from "#components/Rereading";
import { BareNotice } from "#components/Show";
import type { CustomerVisit } from "#domain/Site";

import { commands } from "./Client.ts";
import { Texts } from "./Texts.ts";

/** Whether someone has signed in, but has not confirmed their address yet. */
export const hasUnconfirmedAddress = ({ person }: Pick<CustomerVisit, "person">): boolean =>
  person !== null && !person.isVerified;

class AskForLink extends UiHttpApi.CommandService<AskForLink>()("customer/AskForLink", {
  ...commands,
  group: "self",
  endpoint: "requestVerification",
}) {}
const SendAgain = Action.make("SendAgain", Schema.Null, { command: AskForLink, args: () => ({}) });

const Message = UiSchema.TaggedEnum({ Sent: {}, CameBack: {} });

export const UnconfirmedAddress = Html.component({
  name: "UnconfirmedAddress",
  props: Schema.Struct({}),
  model: Schema.Struct({ hasSentLink: Schema.Boolean }),
  message: Message,
  reads: { texts: Texts },
})
  .make({
    init: () => ({ hasSentLink: false }),
    update: {
      Sent: () => ({ hasSentLink: true }),
      CameBack: ($) => $.run(Reread.make().pipe(Command.asNoop)),
    },
    // They read the mail in another window or on another device, and have confirmed the address there when they come back.
    subscriptions: () => [HtmlSubscription.onWindow("focus", () => Message.CameBack())],
    view: (h, { hasSentLink }) => {
      const { frame } = h.reads.texts;
      return BareNotice(h, "warn")
        .attr("role", "status")
        .children(
          Icon(h, "mail"),
          h.p(hasSentLink ? frame.sent : frame.unverified),
          !hasSentLink &&
            SendAgain(h, {
              props: { subject: null, label: frame.sendAgain },
              onEmit: { Done: () => Message.Sent() },
            }),
        );
    },
  })
  .pipe(Component.provide([AskForLink.layer, Reread.layer]));
