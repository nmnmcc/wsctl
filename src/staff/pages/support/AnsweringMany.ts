/** One answer to several tickets, each in the language of whoever asked. If they ask because of an issue, it begins with what was told of that. */
import { Array, Option, pipe, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import { NetworkIssueId } from "#domain/Ids";
import { Language } from "#domain/Language";
import { Refusals } from "#domain/Several";
import { SeenTicket, StaffTicketEntry, TicketsAnswer } from "#domain/Support";
import type { Translated } from "#domain/Translated";

import { commands, queries } from "../../Client.ts";
import { ReadIn, writtenIn } from "../../ReadIn.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Choices, statusesIn } from "./Desk.ts";

const group = "staffTickets";

class AnswerTickets extends UiHttpApi.CommandService<AnswerTickets>()("staff/AnswerTickets", {
  ...commands,
  group,
  endpoint: "answerSome",
}) {}
class ReadIssueAsAnswer extends UiHttpApi.QueryService<ReadIssueAsAnswer>()("staff/ReadIssueAsAnswer", {
  ...queries,
  group,
  endpoint: "issue",
}) {}

/** The issue because of which the tickets of a list were asked. */
const issueAsked = {
  query: ReadIssueAsAnswer,
  args: ({ props: { issueId } }: { readonly props: { readonly issueId?: NetworkIssueId | undefined } }) =>
    issueId === undefined ? undefined : { params: { id: issueId } },
};

/** Says that a list has only the tickets that were asked because of an issue, and leads to it and to the whole list. */
export const AskedBecauseOf = Html.component({
  name: "AskedBecauseOf",
  props: Schema.Struct({ issueId: Schema.optional(NetworkIssueId), whole: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { issue: issueAsked },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { issueId, whole } = h.props;
      if (issueId === undefined) return h.span.attr("hidden", "");
      const title = Option.match(AsyncResult.value(h.queries.issue), {
        onNone: () => texts.sales.selection.text,
        onSome: (issue) => words.translate(issue.title),
      });
      return Notice(
        h,
        "info",
        visit.sees("NetworkIssue")
          ? h.a.attr("href", StaffRoute.NetworkIssue.href({ params: { id: issueId } })).children(title)
          : h.span(title),
        h.a.attr("href", whole).children(texts.sales.selection.all),
      );
    },
  })
  .pipe(Component.provide(ReadIssueAsAnswer.layer));

const AnswerForm = Form.about("TicketsAnswerForm", Schema.Array(SeenTicket), {
  input: TicketsAnswer.mapFields(Struct.omit(["tickets"])),
  command: AnswerTickets,
  args: (payload, tickets) => ({ payload: { ...payload, tickets } }),
});

/** The languages in which the tickets are answered, with how many of them there are of each. */
const spokenIn = (tickets: ReadonlyArray<StaffTicketEntry>) =>
  pipe(
    Language.literals,
    Array.map((language) => ({ language, count: Array.countBy(tickets, (ticket) => ticket.language === language) })),
    Array.filter(({ count }) => count > 0),
  );

const Message = UiSchema.TaggedEnum({ Sent: { refused: Refusals(Schema.String) } });
const Events = UiSchema.TaggedEnum({ Answered: { refused: Refusals(Schema.String) } });

export const AnsweringMany = Html.component({
  name: "AnsweringMany",
  props: Schema.Struct({
    chosen: Schema.Array(StaffTicketEntry),
    back: Schema.String,
    statuses: Choices.fields.statuses,
    issueId: Schema.optional(NetworkIssueId),
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
  queries: { issue: issueAsked },
})
  .make({
    init: () => null,
    update: { Sent: ($, { refused }) => $.emit(Events.Answered({ refused })) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { deedTitles, state } = texts.support.tickets;
      const { back, chosen, issueId, statuses } = h.props;
      const answering = (message: Translated) =>
        AnswerForm(h, {
          props: {
            subject: Array.map(chosen, Struct.pick(["id", "lastReplyAt"])),
            initial: { message, status: "answered" },
          },
          onEmit: { Sent: ({ result }) => Message.Sent({ refused: result }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const written = fields.cell("message");
            return fields.form(
              fields.translated(written, { label: texts.support.ticket.answer, rows: 8, markdown: [] }),
              Part(
                h,
                { title: texts.campaigns.recipients },
                ReadIn(h, words, texts, [writtenIn(written.value)], spokenIn(chosen)),
              ),
              fields.select(fields.cell("status"), { label: state, options: statusesIn(words, statuses) }),
              fields.finish(deedTitles.answer(words.format.count(chosen.length)), back),
            );
          },
        });
      return issueId === undefined ? answering({}) : Loaded(h, words, h.queries.issue, ({ body }) => answering(body));
    },
  })
  .pipe(Component.provide([AnswerTickets.layer, ReadIssueAsAnswer.layer]));
