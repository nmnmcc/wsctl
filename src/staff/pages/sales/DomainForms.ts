/** The forms about one domain: its record, its name servers, and what its registry asks. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { QuestionFields } from "#components/CustomFields";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Words } from "#components/Words";
import { addYears } from "#domain/CalendarDate";
import { answersOf, questionsOf } from "#domain/CustomFields";
import { StaffDomainView, TransferStop, WorkDone } from "#domain/Domains";
import { DomainId } from "#domain/Ids";
import type { HandWork } from "#domain/Job";
import { Questions } from "#domain/Questions";

import { commands } from "../../Client.ts";
import { CustomerFront } from "../../CustomerBar.ts";
import { Texts } from "../../Texts.ts";
import { GivingHoldings } from "./GivingHoldings.ts";
import { RenewingDomain } from "./RenewingDomain.ts";

class AnswerRegistry extends UiHttpApi.CommandService<AnswerRegistry>()("staff/AnswerRegistry", {
  ...commands,
  group: "staffDomains",
  endpoint: "answerRegistry",
}) {}

class RecordWork extends UiHttpApi.CommandService<RecordWork>()("staff/RecordWork", {
  ...commands,
  group: "staffDomains",
  endpoint: "recordWork",
}) {}

class RecallDomain extends UiHttpApi.CommandService<RecallDomain>()("staff/RecallDomain", {
  ...commands,
  group: "staffDomains",
  endpoint: "recall",
}) {}

const RecallForm = Form.about("RecallForm", DomainId, {
  input: TransferStop,
  command: RecallDomain,
  needs: "services.commands",
  args: (payload, id) => ({ params: { id }, payload }),
});

const WorkForm = Form.about("WorkForm", DomainId, {
  input: WorkDone,
  command: RecordWork,
  needs: "services.commands",
  args: (payload, id) => ({ params: { id }, payload }),
});

const RegistryForm = Form.about("RegistryForm", DomainId, {
  input: Schema.Struct({ questions: Questions }),
  command: AnswerRegistry,
  needs: "services.commands",
  args: ({ questions }, id) => ({ params: { id }, payload: { answers: answersOf(questions) } }),
});

const Message = UiSchema.TaggedEnum({ Finished: {} });
const Events = UiSchema.TaggedEnum({ Finished: {} });

export const DomainForms = Html.component({
  name: "DomainForms",
  props: Schema.Struct({
    domain: StaffDomainView,
    form: Schema.NullOr(Schema.Literals(["done", "handover", "recall", "registry", "renew"])),
    /** The page without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.emit(Events.Finished()) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { common } = words.messages;
      const { domain: own, ...sales } = texts.sales;
      const { back, domain, form: open } = h.props;
      const { id } = domain;
      const onEmit = { Sent: () => Message.Finished() };

      const answering = () =>
        RegistryForm(h, {
          props: { subject: id, initial: { questions: questionsOf(domain.registryFields) } },
          onEmit,
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const fixed = Array.filter(domain.registryFields, ({ isChangeable }) => !isChangeable);
            return fields.form(
              Array.isReadonlyArrayNonEmpty(fixed) &&
                h.p.children(
                  own.registry.fixed(words.format.list(Array.map(fixed, ({ name }) => words.translate(name)))),
                ),
              ...QuestionFields(h, words, fields, fields.cell("questions"), domain.registryFields),
              fields.finish(common.save, back),
            );
          },
        });

      const recording = (work: HandWork) =>
        WorkForm(h, {
          props: {
            subject: id,
            initial: {
              work,
              // A renewal is paid until its next day, and a new domain for its years.
              expiresOn: work === "renew" ? domain.nextDue : addYears(words.today, domain.years),
            },
          },
          onEmit,
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.day(fields.cell("expiresOn"), { label: sales.domains.expiresOn, hint: own.expiryHint }),
              fields.finish(common.save, back),
            );
          },
        });

      const forms = {
        done: {
          title: domain.left === null ? null : own.recorded[domain.left],
          form: () => (domain.left === null ? null : recording(domain.left)),
        },
        handover: {
          title: sales.handover.link,
          form: () =>
            GivingHoldings(h, { props: { begin: { _tag: "Domain", id }, back }, onEmit: { Finished: onEmit.Sent } }),
        },
        recall: {
          title: own.recall.title,
          form: () =>
            RecallForm(h, {
              props: { subject: id, initial: { reason: "" }, success: own.recall.done },
              onEmit,
              view: (form) => {
                const fields = Fields.of(h, words, form);
                return fields.form(
                  h.p(own.recall.about),
                  fields.text(fields.cell("reason"), { label: sales.order.reason, hint: own.recall.hint }),
                  fields.finish(own.recall.title, back, "bad"),
                );
              },
            }),
        },
        registry: { title: own.registry.edit, form: () => answering() },
        renew: {
          title: own.renewal,
          form: () => RenewingDomain(h, { props: { id, back }, onEmit: { Finished: onEmit.Sent } }),
        },
      };
      return CustomerFront(h, domain.customer.id, {
        props: { name: "form", title: open === null ? null : forms[open].title },
        slots: { form: open === null ? null : h.div.key(open).children(forms[open].form()) },
      });
    },
  })
  .pipe(Component.provide([AnswerRegistry.layer, RecallDomain.layer, RecordWork.layer]));
