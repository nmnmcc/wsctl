/** A mail that a customer got. It can go once more to whoever of the account is to have it. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LoadedPage } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Words } from "#components/Words";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { MailBadge } from "../logs/MailParts.ts";
import { MailDownload, MailSheet } from "../logs/MailSheet.ts";
import { MailAgain } from "./MailAgain.ts";

class GetMail extends UiHttpApi.QueryService<GetMail>()("staff/GetCustomerMail", {
  ...queries,
  group: "mailLog",
  endpoint: "getOfCustomer",
}) {}

const Message = UiSchema.TaggedEnum({ Sent: {} });

const { CustomerMails: mails } = Router.navigable(StaffRoute);

export const CustomerMail = Html.component({
  name: "CustomerMail",
  props: Schema.Struct({ route: StaffRoute.subset(["CustomerMail"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    mail: {
      query: GetMail,
      args: ({ props }) => ({ params: { customerId: props.route.params.id, id: props.route.params.mail } }),
    },
  },
})
  .make({
    init: () => null,
    update: {
      // The list has it as soon as it has gone.
      Sent: ($) => $.run(mails.push({ params: { id: $.props.route.params.id } }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { params, search } = h.props.route;
      return LoadedPage(h, words, h.queries.mail, (mail) => {
        const isRepeatable = Array.isReadonlyArrayNonEmpty(mail.languages);
        return Page(h, {
          props: { title: mail.subject },
          view: (page) =>
            h.article.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1),
                state: MailBadge(h, texts, mail),
                actions: [
                  isRepeatable &&
                    Opening(h, {
                      props: {
                        label: texts.logs.mails.again,
                        look: "main",
                        href: StaffRoute.CustomerMail.href({ params, search: { do: "resend" } }),
                        icon: "send",
                        needs: "customers.change",
                      },
                    }),
                  MailDownload(h, h.reads, mail.id),
                ],
              }),
              isRepeatable &&
                MailAgain(h, {
                  props: {
                    customerId: params.id,
                    mail,
                    isOpen: search.do === "resend",
                    back: StaffRoute.CustomerMail.href({ params }),
                  },
                  onEmit: { Sent: () => Message.Sent() },
                }),
              MailSheet(h, { props: { mail } }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetMail.layer]));
