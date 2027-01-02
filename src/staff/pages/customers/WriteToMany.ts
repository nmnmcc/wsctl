/** A mail to some customers at once, in as many languages as they read. Who gets it is counted before it is sent. */
import { Option, Schema, Struct } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Outcome, Submit } from "#components/Submission";
import { Words } from "#components/Words";
import { Language } from "#domain/Language";
import { Audience, Mailing } from "#domain/Mailings";
import { Sender, usualSender } from "#domain/Message";
import { find } from "#domain/Translated";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { blankDraft } from "../setup/Drafts.ts";
import { KindInput } from "./Kinds.ts";
import { begun, Keep, Sending, SendMailing, TemplateInput, Went } from "./MailingParts.ts";
import { Reached } from "./Reached.ts";
import { SenderInput } from "./Senders.ts";
import { Writing } from "./Writing.ts";

/** Those whom a mail can go to that is the same for all of them. */
export const Several = Schema.Union([Audience.cases.Customers, Audience.cases.Orders]);

const Composed = Schema.Struct({ ...Mailing.fields, audience: Several, sender: Sender, ...begun });

/** What is sent of what was written. */
const sendingOf = ({ enclosures, ...composed }: typeof Composed.Type): typeof Sending.Type => ({
  mailing: Struct.omit(composed, ["begun"]),
  files: enclosures.files,
});

/** It is only sent through its button, which asks once more. Until all is there, the button shows what is missing. */
const MailingForm = Form.make("MailingForm", { input: Composed, command: SendMailing, args: sendingOf });

const SendButton = Action.make("SendButton", Sending, { command: SendMailing, args: (sending) => sending });

const read = Schema.decodeOption(Composed);

/** One after the other, they cannot be misunderstood. */
const Step = <M, C extends View.Children<M>>(h: Html.H<M>, index: number, title: string, ...children: C) =>
  h.section
    .class("step stack")
    .children(
      h.h2
        .class("with-icon")
        .children(h.span.class("step-number").attr("aria-hidden", "true").children(`${index}`), title),
      ...children,
    );

const Message = UiSchema.TaggedEnum({ Chosen: { language: Language }, Sent: Went });

export const WriteToMany = Html.component({
  name: "WriteToMany",
  props: Schema.Struct({ audience: Several }),
  model: Schema.Struct({
    /** The language whose text is open, if it is not the one of the house. */
    language: Schema.NullOr(Language),
  }),
  message: Message,
  events: UiSchema.TaggedEnum({ Sent: Went }),
  reads: { words: Words, texts: Texts, visit: Visit },
}).make({
  init: () => ({ language: null }),
  update: {
    Chosen: (_, { language }) => ({ language }),
    Sent: ($, sent) => $.emit(sent),
  },
  view: (h, { language: opened }) => {
    const { texts, visit, words } = h.reads;
    const { mailing: own } = texts.customers;
    const { audience } = h.props;
    return MailingForm(h, {
      props: {
        success: null,
        subject: null,
        initial: {
          audience,
          draft: { [words.house]: blankDraft },
          templateId: null,
          sender: usualSender,
          kind: "notice",
          begun: null,
          enclosures: { files: [], limits: visit.site.files.messages },
        },
      },
      onEmit: { Sent: ({ result }) => Message.Sent({ mailed: result }) },
      view: (form) => {
        const fields = Fields.of(h, words, form);
        const { value: values } = form.whole;
        return fields.sections(
          Step(
            h,
            1,
            own.audience,
            h.div
              .class("form")
              .children(
                h.p(own.to[audience._tag]),
                SenderInput(h, texts, fields, fields.cell("sender")),
                KindInput(texts, fields, fields.cell("kind")),
              ),
          ),
          Step(
            h,
            2,
            own.content,
            h.div.class("form").children(
              TemplateInput(h, texts, words, fields, {
                topic: "Customer",
                value: values,
                write: (picked) => ({
                  ...values,
                  templateId: picked?.templateId ?? null,
                  begun: picked?.begun ?? null,
                  draft: picked?.drafts ?? values.draft,
                  sender: picked?.sender ?? values.sender,
                }),
              }),
            ),
            Writing(h, texts, words, form, fields, fields.cell("draft"), {
              opened,
              onSelect: (language) => Message.Chosen({ language }),
              purpose: "Customer",
            }),
            Keep(h, texts, {
              name: find(values.draft, [words.house])?.text.subject ?? "",
              topic: "Customer",
              drafts: values.draft,
            }),
          ),
          Step(
            h,
            3,
            own.sending,
            Reached(h, { props: { meant: { audience, kind: values.kind } } }),
            Option.match(read(values), {
              onNone: () =>
                h.div
                  .class("stack")
                  .children(
                    Outcome(h, words, form.submission),
                    h.p.class("faint").children(own.unfinished),
                    Submit(h, own.send, form.submission),
                  ),
              onSome: (composed) =>
                SendButton(h, {
                  props: {
                    subject: sendingOf(composed),
                    label: own.send,
                    look: "main",
                    doubt: { question: own.question, consequence: own.consequence },
                  },
                  onEmit: { Done: ({ result }) => Message.Sent({ mailed: result }) },
                }),
            }),
          ),
        );
      },
    });
  },
});
