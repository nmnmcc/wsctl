/**
 * What staff write in a project: notes among themselves, in which whoever is
 * named with an @ gets a mail, and messages that the customer reads as well.
 */
import { Array, Option, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Attached } from "#components/Attached";
import { Segments } from "#components/Control";
import { TalkBefore } from "#components/Conversation";
import * as Fields from "#components/Fields";
import { Enclosures, Files, packing } from "#components/Files";
import * as Form from "#components/Form";
import { ProjectMessage } from "#components/Projects";
import { Part } from "#components/Record";
import { Outcome, Submit } from "#components/Submission";
import { Words } from "#components/Words";
import { peopleIn, quotesIn } from "#components/Writing";
import { ProjectId } from "#domain/Ids";
import { ProjectMessageInput, ProjectView } from "#domain/Projects";
import { addressIn } from "#domain/Site";
import { Colleague } from "#domain/Support";

import { addresses, commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const pack = packing(ProjectMessageInput);

class PostMessage extends UiHttpApi.CommandService<PostMessage>()("staff/PostMessage", {
  ...commands,
  group: "projects",
  endpoint: "post",
  args: { params: Schema.Struct({ id: ProjectId }), input: ProjectMessageInput, files: Files },
  request: ({ files, input, params }) => ({ params, payload: pack(input, files) }),
}) {}

const WritingForm = Form.about("ProjectWritingForm", ProjectId, {
  input: Schema.Struct({ ...ProjectMessageInput.fields, enclosures: Enclosures }),
  command: PostMessage,
  args: ({ enclosures, ...input }, id) => ({ params: { id }, input, files: enclosures.files }),
  // The next one is a note again, so that nothing goes to the other side that was not meant for it.
  isOnceOnly: true,
});

export const ProjectTalk = Html.component({
  name: "ProjectTalk",
  props: Schema.Struct({ project: ProjectView, workers: Schema.Array(Colleague) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { talk: own } = texts.projects;
      const { project, workers } = h.props;
      const { before, customer, id, messages, tickets } = project;

      const writing = WritingForm(h, {
        props: {
          subject: id,
          success: own.posted,
          initial: {
            message: "",
            toCustomer: false,
            enclosures: { files: [], limits: visit.site.files.messages },
          },
        },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const toCustomer = fields.cell("toCustomer");
          return h.div.class("composer composer-brief", !toCustomer.value && "message-note").children(
            fields.form(
              customer !== null &&
                h.div.class("row-apart").children(
                  form.control(h, toCustomer.path, (within, tell) =>
                    Segments(within, {
                      label: own.title,
                      name: form.id(toCustomer.path),
                      options: [
                        { value: "note", label: own.note },
                        { value: "customer", label: own.toCustomer },
                      ],
                      value: toCustomer.value ? "customer" : "note",
                      onPick: (picked) => tell(toCustomer.set(picked === "customer")),
                    }),
                  ),
                ),
              h.div.class("composer-text").children(
                // oxlint-disable-next-line typescript/no-unnecessary-type-arguments -- Left out, it would be anything at all.
                fields.writing<never>(fields.cell("message"), {
                  label: toCustomer.value ? own.message : own.note,
                  rows: 4,
                  isOwn: true,
                  ready: [
                    peopleIn(own.mention, workers, visit.session),
                    quotesIn(
                      words,
                      messages,
                      ({ isStaff, name }) => name ?? (isStaff ? own.former : texts.projects.project.customer),
                    ),
                  ],
                  enclosures: fields.cell("enclosures"),
                  tools: ({ files, lists, preview }) => [...lists, files, preview],
                }),
              ),
              h.div.class("composer-end").children(
                Outcome(h, words, form.submission),
                h.div.class("row").children(
                  // The page has a button of its own that stands out.
                  Submit(h, toCustomer.value ? own.post : words.messages.common.save, form.submission, "side"),
                ),
              ),
            ),
          );
        },
      });

      return Part(
        h,
        { title: own.title },
        Array.isReadonlyArrayNonEmpty(messages) &&
          h.div.attrs({ role: "log", "aria-label": own.title }).children(
            h.ol.class("conversation").children(
              ...Array.map(messages, (message) =>
                ProjectMessage(h, words, message, {
                  isNote: !message.toCustomer,
                  mark: !message.isStaff
                    ? texts.projects.project.customer
                    : message.toCustomer
                      ? own.toCustomer
                      : own.note,
                  operator: own.former,
                  attached: Attached(h, words, message.files, (fileId) =>
                    addressIn(visit.site, addresses.projects.download({ params: { id, fileId } })),
                  ),
                }),
              ),
            ),
          ),
        ...Array.map(before, (talk) =>
          TalkBefore(h, words, talk, {
            link: Option.match(
              Array.findFirst(tickets ?? [], ({ number }) => number === talk.number),
              {
                onNone: () => h.span(talk.subject),
                onSome: (ticket) =>
                  h.a.attr("href", StaffRoute.Ticket.href({ params: { id: ticket.id } })).children(talk.subject),
              },
            ),
            voice: ({ author, name }) => ({
              side: author === "staff" ? "staff" : "requester",
              name: name ?? (author === "staff" ? own.former : texts.projects.project.customer),
              role: author === "staff" ? null : texts.projects.project.customer,
            }),
            href: (file) => addressIn(visit.site, addresses.staffTickets.download({ params: { id: file } })),
          }),
        ),
        writing,
      );
    },
  })
  .pipe(Component.provide(PostMessage.layer));
