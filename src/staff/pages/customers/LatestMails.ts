/** The last mails that a customer got, for whoever writes the next one. */
import { Array, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Html } from "effect/ui/html";

import { Brief } from "#components/Brief";
import { Words } from "#components/Words";
import { CustomerId } from "#domain/Ids";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { MailBadge } from "../logs/MailParts.ts";
import { ListCustomerMails } from "./Records.ts";

/** The page with it provides this. */
export const latestLayer = ListCustomerMails.layer;

const most = 3;

export const LatestMails = Html.component({
  name: "LatestMails",
  props: Schema.Struct({ customerId: CustomerId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    mails: {
      query: ListCustomerMails,
      args: ({ props: { customerId } }) => ({ params: { customerId }, query: {} }),
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, words } = h.reads;
    const params = { id: h.props.customerId };
    return Brief(
      h,
      words,
      AsyncResult.map(h.queries.mails, ({ entries }) => ({ entries: Array.take(entries, most) })),
      {
        title: texts.customers.mailing.latest,
        all: { label: words.messages.common.all, href: StaffRoute.CustomerMails.href({ params }) },
        empty: { add: null },
        what: ({ createdAt, id, subject }) =>
          h.div(
            h.a.attr("href", StaffRoute.CustomerMail.href({ params: { ...params, mail: id } })).children(subject),
            h.p.class("faint small").children(words.format.instant(createdAt)),
          ),
        state: (mail) => MailBadge(h, texts, mail),
      },
    );
  },
});
