/** Makes a ticket of its own of messages that are about something else. Beside them is what both tickets will be. */
import { Array, Option, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded, LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Part } from "#components/Record";
import { serviceChoices } from "#components/ServiceChoices";
import { TicketBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { TicketId, TicketReplyId } from "#domain/Ids";
import { plainOf } from "#domain/Markdown";
import { SplitQuestion, type StaffReplyView, StaffTicketView, TicketSplit } from "#domain/Support";
import { Priority } from "#domain/Vocabulary";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListCustomerServices } from "../customers/Records.ts";
import { colleaguesIn, departmentsIn, DueBy, ListColleagues, ListDepartments, thoseAt } from "./Desk.ts";
import { GetTicket } from "./Ticket.ts";

class Split extends UiHttpApi.CommandService<Split>()("staff/SplitTicket", {
  ...commands,
  group: "staffTickets",
  endpoint: "split",
}) {}
class ForeseeSplit extends UiHttpApi.QueryService<ForeseeSplit>()("staff/ForeseeSplit", {
  ...queries,
  group: "staffTickets",
  endpoint: "foreseeSplit",
}) {}

const SplitForm = Form.about("SplitForm", TicketId, {
  input: TicketSplit,
  command: Split,
  args: (payload, id) => ({ params: { id }, payload }),
});

const readQuestion = Schema.decodeOption(SplitQuestion);

const AfterSplitting = Html.component({
  name: "AfterSplitting",
  props: Schema.Struct({ ticket: StaffTicketView, question: Schema.NullOr(SplitQuestion) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    parts: {
      query: ForeseeSplit,
      args: ({ props: { question, ticket } }) =>
        question === null ? undefined : { params: { id: ticket.id }, payload: question },
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, words } = h.reads;
    const { split: own, tickets } = texts.support;
    const { question, ticket } = h.props;
    return h.div.children(
      question !== null &&
        Part(
          h,
          { title: own.after },
          Loaded(h, words, h.queries.parts, ({ left, made }) =>
            Table(h, words, {
              rows: [
                { ...left, name: ticket.number },
                { ...made, name: texts.titles.NewTicket },
              ],
              key: ({ name }) => name,
              empty: { add: null },
              columns: [
                { name: tickets.ticket, cell: ({ name }) => name },
                {
                  name: words.messages.common.conversation.label,
                  isNumber: true,
                  cell: ({ messages }) => words.format.number(messages),
                },
                { name: tickets.state, cell: ({ status }) => TicketBadge(h, words, status) },
                { name: tickets.dueAt, isNumber: true, cell: ({ dueAt }) => dueAt && DueBy(h, words, dueAt) },
              ],
            }),
          ),
        ),
    );
  },
});

const Message = UiSchema.TaggedEnum({ Made: { id: TicketId } });

const { Ticket: address } = Router.navigable(StaffRoute);

const Splitting = Html.component({
  name: "Splitting",
  props: Schema.Struct({ ticket: StaffTicketView, first: Schema.NullOr(TicketReplyId) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    departments: { query: ListDepartments, args: () => ({}) },
    colleagues: { query: ListColleagues, args: () => ({}) },
    services: {
      query: ListCustomerServices,
      args: ({ props: { ticket }, reads: { visit } }) =>
        ticket.requester._tag === "Customer" && visit.may("services")
          ? { query: { customerId: ticket.requester.id } }
          : undefined,
    },
  },
}).make({
  init: () => null,
  update: { Made: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
  view: (h) => {
    const { texts, visit, words } = h.reads;
    const { format, messages } = words;
    const { common, vocabulary } = messages;
    const { newTicket, split: own, ticket: roles, tickets } = texts.support;
    const { first, ticket } = h.props;
    const { id } = ticket;
    const departments = Option.getOrElse(AsyncResult.value(h.queries.departments), Array.empty);
    const colleagues = Option.getOrElse(AsyncResult.value(h.queries.colleagues), Array.empty);
    const services = pipe(
      AsyncResult.value(h.queries.services),
      Option.match({ onNone: () => [], onSome: ({ entries }) => entries }),
    );

    /** All that somebody has written, as what is moved is chosen by that. */
    const offerOf = ({
      attachments,
      author,
      createdAt,
      id: value,
      internal,
      message,
      name,
      notation,
    }: StaffReplyView) => ({
      value,
      label: pipe([name ?? roles[author], ...(internal ? [roles.note] : [])], Array.join(" · ")),
      about: pipe(
        [notation === "plain" ? message : plainOf(message), format.list(Array.map(attachments, (file) => file.name))],
        Array.filter((text) => text !== ""),
        Array.join("\n"),
      ),
      end: format.instant(createdAt),
    });

    return SplitForm(h, {
      props: {
        subject: id,
        initial: {
          replies: Array.fromNullishOr(first),
          departmentId: ticket.departmentId,
          assigneeId: null,
          serviceId: ticket.service?.id ?? null,
          subject: "",
          priority: ticket.priority,
          tells: false,
        },
      },
      onEmit: { Sent: ({ result }) => Message.Made({ id: result.id }) },
      view: (form) => {
        const fields = Fields.of(h, words, form);
        const { value } = form.whole;
        const { departmentId, priority, replies } = value;
        const takers = thoseAt(colleagues, departmentId);
        return fields.sheet(
          h.div.class("parts").children(
            fields.checks(fields.cell("replies"), {
              label: common.conversation.label,
              hint: Array.isReadonlyArrayEmpty(replies)
                ? own.repliesHint
                : common.several.count(format.number(replies.length)),
              options: Array.map(ticket.replies, offerOf),
            }),
            h.div.class("stack stack-l").children(
              Part(
                h,
                { title: texts.titles.NewTicket },
                // It has the whole width, as a subject is longer than what is chosen below it.
                h.div.children(fields.text(fields.cell("subject"), { label: tickets.subject })),
                h.div.class("columns columns-s").children(
                  fields.select(
                    {
                      ...fields.cell("departmentId"),
                      // Somebody who does not see the tickets there cannot take care of one.
                      set: (to) => ({
                        ...value,
                        departmentId: to,
                        assigneeId: Array.findFirst(thoseAt(colleagues, to), (one) => one.id === value.assigneeId).pipe(
                          Option.map((one) => one.id),
                          Option.getOrNull,
                        ),
                      }),
                    },
                    { label: tickets.department, options: departmentsIn(words, departments) },
                  ),
                  fields.optionalSelect(fields.cell("assigneeId"), {
                    label: tickets.assignee,
                    none: tickets.nobody,
                    options: colleaguesIn(takers, visit.session, tickets.me),
                  }),
                  fields.select(fields.cell("priority"), {
                    label: newTicket.priority,
                    options: Array.map(Priority.literals, (one) => ({ value: one, label: vocabulary.priority[one] })),
                  }),
                  Array.isReadonlyArrayNonEmpty(services) &&
                    fields.optionalSelect(fields.cell("serviceId"), {
                      label: newTicket.service,
                      none: common.none,
                      options: serviceChoices(words, services),
                    }),
                ),
                fields.checkbox(fields.cell("tells"), { label: own.tells }),
              ),
              AfterSplitting(h, {
                props: { ticket, question: Option.getOrNull(readQuestion({ departmentId, priority, replies })) },
              }),
            ),
          ),
          fields.finish(own.make, StaffRoute.Ticket.href({ params: { id } })),
        );
      },
    });
  },
});

export const SplitTicket = Html.component({
  name: "SplitTicket",
  props: Schema.Struct({ route: StaffRoute.subset(["SplitTicket"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { ticket: { query: GetTicket, args: ({ props }) => ({ params: props.route.params }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      return LoadedPage(h, words, h.queries.ticket, (ticket) =>
        Page(h, {
          props: { title: texts.titles.SplitTicket },
          view: (page) =>
            h.section
              .class("stack stack-l")
              .children(
                h.div
                  .class("stack")
                  .children(
                    page.title(h.h1),
                    h.p(
                      h.a.attr("href", StaffRoute.Ticket.href({ params: { id: ticket.id } })).children(ticket.subject),
                    ),
                  ),
                Splitting(h, { props: { ticket, first: h.props.route.search.reply ?? null } }),
              ),
        }),
      );
    },
  })
  .pipe(
    Component.provide([
      GetTicket.layer,
      ListDepartments.layer,
      ListColleagues.layer,
      ListCustomerServices.layer,
      ForeseeSplit.layer,
      Split.layer,
    ]),
  );
