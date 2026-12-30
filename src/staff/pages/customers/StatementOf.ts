/** The statement of a customer's account for some days, to read, to keep, and to send to them. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { SpanViews } from "#components/SpanViews";
import { StatementTable } from "#components/Statement";
import { Words } from "#components/Words";
import { CustomerId } from "#domain/Ids";
import { addressIn } from "#domain/Site";
import { Span, SpanFilter, spanOf } from "#domain/Spans";

import { addresses, commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetStatement extends UiHttpApi.QueryService<GetStatement>()("staff/GetStatement", {
  ...queries,
  group: "staffStatements",
  endpoint: "get",
}) {}
class SendStatement extends UiHttpApi.CommandService<SendStatement>()("staff/SendStatement", {
  ...commands,
  group: "staffStatements",
  endpoint: "send",
}) {}

const SendButton = Action.make("SendStatementButton", Schema.Struct({ id: CustomerId, span: Span }), {
  command: SendStatement,
  args: ({ id, span }) => ({ params: { id }, payload: span }),
});

export const StatementOf = Html.component({
  name: "StatementOf",
  props: Schema.Struct({
    customerId: CustomerId,
    /** The days that somebody asks for. */
    asked: SpanFilter,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    statement: {
      query: GetStatement,
      args: ({ props: { asked, customerId } }) => ({ params: { id: customerId }, query: asked }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { statement: own } = texts.customers;
      const { asked, customerId: id } = h.props;
      const span = spanOf(asked, words.today);
      return Part(
        h,
        {
          title: own.title,
          more: h.div.class("row").children(
            h.a
              .attrs({
                href: addressIn(visit.site, addresses.staffStatements.document({ params: { id }, query: asked })),
                rel: "external",
                download: "",
              })
              .children(own.download),
            SendButton(h, { props: { subject: { id, span }, label: own.send, look: "text", success: own.sent } }),
          ),
        },
        SpanViews(h, { props: { span, from: asked.from, until: asked.until, today: words.today } }),
        Loaded(h, words, h.queries.statement, (statement) =>
          StatementTable(h, words, statement, {
            invoice: (invoice) => StaffRoute.Invoice.href({ params: { id: invoice } }),
          }),
        ),
      );
    },
  })
  .pipe(Component.provide([GetStatement.layer, SendStatement.layer]));
