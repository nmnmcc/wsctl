/** What is known of those whose mails wait in a ticket, beside them: whoever lets one in answers for that. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Loaded } from "#components/Loaded";
import { Part, PartLink } from "#components/Record";
import { Facts } from "#components/Show";
import { Words } from "#components/Words";
import { CustomerId, TicketId } from "#domain/Ids";
import { Email } from "#domain/Text";

import { queries } from "../../Client.ts";
import { findingFacts } from "../../Findings.ts";
import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { AddMailFilter } from "./Desk.ts";

class GetStrangers extends UiHttpApi.QueryService<GetStrangers>()("staff/GetStrangers", {
  ...queries,
  group: "staffTickets",
  endpoint: "strangers",
}) {}

const BlockButton = Action.make("BlockButton", Email, {
  command: AddMailFilter,
  args: (value) => ({ payload: { field: "sender" as const, operator: "is" as const, value, sparesCustomers: false } }),
});

export const Strangers = Html.component({
  name: "Strangers",
  props: Schema.Struct({
    ticketId: TicketId,
    /** Whose ticket it is, unless a guest asked. */
    customerId: Schema.NullOr(CustomerId),
    /** The addresses of whoever asked and of those who get copies. */
    participants: Schema.Array(Email),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { strangers: { query: GetStrangers, args: ({ props: { ticketId } }) => ({ params: { id: ticketId } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { block, held: own } = texts.support.ticket;
      const { format } = words;
      const { common } = words.messages;
      const { customerId, participants } = h.props;
      return Loaded(h, words, h.queries.strangers, (strangers) =>
        h.div.class("stack stack-l").children(
          ...Array.map(strangers, ({ accounts, earlier, findings, id, sender }) => {
            const others = Array.filter(accounts, (account) => account.id !== customerId);
            return h.div.key(id).children(
              Part(
                h,
                {
                  title: strangers.length > 1 ? sender : own.sender,
                  more: BlockButton(h, {
                    key: `block ${id}`,
                    props: {
                      subject: sender,
                      label: block.brief,
                      object: sender,
                      look: "text",
                      doubt: { question: block.question(sender), consequence: block.consequence },
                      success: block.blocked,
                    },
                  }),
                },
                Facts(h, [
                  ...findingFacts(h, texts, findings),
                  [
                    own.earlier,
                    earlier === 0 || !visit.sees("Log")
                      ? format.number(earlier)
                      : h.a
                          .attr("href", StaffRoute.Log.href({ search: { kind: "Incoming", search: sender } }))
                          .children(format.number(earlier)),
                  ],
                  [own.participant, Array.contains(participants, sender) ? common.yes : common.no],
                  [
                    own.contact,
                    others.length < accounts.length
                      ? common.yes
                      : Array.isReadonlyArrayEmpty(others)
                        ? common.no
                        : h.div.children(
                            ...Array.map(others, (account) =>
                              h.div.key(account.id).children(CustomerLink(h, words, visit, account)),
                            ),
                          ),
                  ],
                  [
                    own.original,
                    visit.sees("LogEntry") &&
                      PartLink(h, words, {
                        href: StaffRoute.LogEntry.href({ params: { id } }),
                        label: texts.overview.queue.open,
                        of: own.original,
                      }),
                  ],
                ]),
              ),
            );
          }),
        ),
      );
    },
  })
  .pipe(Component.provide([GetStrangers.layer, AddMailFilter.layer]));
