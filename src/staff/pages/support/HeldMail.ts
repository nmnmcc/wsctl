/** What staff can do about a mail from someone who has no part in the ticket. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { TicketId, TicketReplyId } from "#domain/Ids";
import { Admission } from "#domain/Support";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class Admit extends UiHttpApi.CommandService<Admit>()("staff/AdmitMail", {
  ...commands,
  group: "staffTickets",
  endpoint: "admit",
}) {}
class Dismiss extends UiHttpApi.CommandService<Dismiss>()("staff/DismissMail", {
  ...commands,
  group: "staffTickets",
  endpoint: "dismissMail",
}) {}

const Held = Schema.Struct({ id: TicketId, reply: TicketReplyId });

const AdmitButton = Action.make("AdmitButton", Schema.Struct({ mail: Held, admission: Admission }), {
  command: Admit,
  args: ({ admission, mail }) => ({ params: mail, payload: admission }),
});
const DismissButton = Action.make("DismissButton", Held, {
  command: Dismiss,
  args: (params) => ({ params }),
});
export const HeldMail = Html.component({
  name: "HeldMail",
  props: Schema.Struct({
    mail: Held,
    /** Whether it is the first that waits, which is what is to be done next. */
    isNext: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { held } = h.reads.texts.support.ticket;
      const { isNext, mail } = h.props;
      return h.div.class("row").children(
        AdmitButton(h, {
          key: "admit",
          props: { subject: { mail, admission: { copies: false } }, label: held.admit, look: isNext ? "main" : "side" },
        }),
        AdmitButton(h, {
          key: "copies",
          props: { subject: { mail, admission: { copies: true } }, label: held.admitWithCopies },
        }),
        DismissButton(h, {
          props: {
            subject: mail,
            label: held.dismiss,
            doubt: { question: held.question, consequence: held.consequence },
          },
        }),
      );
    },
  })
  .pipe(Component.provide([Admit.layer, Dismiss.layer]));
