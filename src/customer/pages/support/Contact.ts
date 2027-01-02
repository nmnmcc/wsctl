/** A short form with which readers of a page write to a certain department. */
import { Array, Function, Option, Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { QuestionFields } from "#components/CustomFields";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Words } from "#components/Words";
import { questionOf } from "#domain/CustomFields";
import { DepartmentId } from "#domain/Ids";
import { OpenedTicket } from "#domain/Support";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import {
  following,
  ListDepartments,
  Open,
  OpenTicket,
  OpenTicketAsGuest,
  Question,
  SenderFields,
  unnamed,
  usualPriority,
} from "./Question.ts";

const ContactForm = Form.make("ContactForm", { input: Question, command: Open, args: Function.identity });

const Message = UiSchema.TaggedEnum({ Opened: { ticket: OpenedTicket } });

export const Contact = Html.component({
  name: "Contact",
  props: Schema.Struct({ departmentId: DepartmentId }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { departments: { query: ListDepartments, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Opened: ($, { ticket }) => $.run(following(ticket)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { question: own } = texts.support;
      const { departmentId } = h.props;
      return Loaded(h, words, h.queries.departments, (departments) =>
        Option.match(
          Array.findFirst(departments, ({ id }) => id === departmentId),
          {
            // It is for customers only, or does not take questions any more.
            onNone: () => h.div.attr("hidden", ""),
            onSome: ({ fields: asked }) =>
              ContactForm(h, {
                props: {
                  success: texts.support.ticket.sent,
                  subject: null,
                  initial: {
                    departmentId,
                    questions: Array.map(asked, (field) => questionOf(field)),
                    subject: "",
                    message: "",
                    priority: usualPriority,
                    copies: [],
                    serviceId: null,
                    enclosures: { files: [], limits: visit.site.files.messages },
                    guest: unnamed(words.language, visit),
                  },
                },
                onEmit: { Sent: ({ result }) => Message.Opened({ ticket: result }) },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  const guest = fields.cell("guest");
                  return fields.form(
                    guest.value !== null &&
                      SenderFields(h, words, texts, visit, fields, { ...guest, value: guest.value }),
                    fields.text(fields.cell("subject"), { label: own.subject }),
                    fields.writing(fields.cell("message"), {
                      label: own.message,
                      rows: 6,
                      isOwn: false,
                      enclosures: fields.cell("enclosures"),
                    }),
                    ...QuestionFields(h, words, fields, fields.cell("questions"), asked),
                    fields.submit(own.send),
                  );
                },
              }),
          },
        ),
      );
    },
  })
  .pipe(Component.provide([ListDepartments.layer, OpenTicket.layer, OpenTicketAsGuest.layer]));
