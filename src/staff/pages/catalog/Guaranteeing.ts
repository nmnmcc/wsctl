/** The form that promises somebody a price until a day, whatever becomes of the prices of the store. */
import { Array, Option, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { explain } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close } from "#components/Front";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import { Refused } from "#domain/Errors";
import { HoldingsOrder, HoldingsRefusals, HoldingsWork, oneOfThem } from "#domain/Holdings";

import { recordQueries, RecordField } from "../../RecordField.ts";
import { Texts } from "../../Texts.ts";
import { WorkOnHoldings } from "../sales/ManyHoldings.ts";

const Input = Schema.Struct({
  ...HoldingsOrder.fields,
  work: HoldingsWork.cases.GuaranteePrice,
}).check(oneOfThem);

const GuaranteeForm = Form.make("GuaranteeForm", {
  input: Input,
  command: WorkOnHoldings,
  args: (payload) => ({ payload }),
  needs: "services.change",
});

const Message = UiSchema.TaggedEnum({ Sent: { refused: HoldingsRefusals } });

export const Guaranteeing = Html.component({
  name: "Guaranteeing",
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: {
      Sent: ($, { refused }) => {
        const { words } = $.reads;
        return Option.match(Array.head(refused), {
          onNone: () =>
            $.run(Close.make({ name: "form" }).pipe(Command.asNoop)).send(
              ToastProvider,
              told(words.messages.common.saved),
            ),
          onSome: (refusal) => $.send(ToastProvider, told(explain(new Refused(refusal), words))),
        });
      },
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { priceChange: own } = texts.sales;
      return GuaranteeForm(h, {
        props: {
          subject: null,
          initial: { services: [], domains: [], work: { _tag: "GuaranteePrice", until: "" } },
          success: null,
        },
        onEmit: { Sent: ({ result }) => Message.Sent({ refused: result }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const { value: whole } = form.whole;
          const [service] = whole.services;
          const [domain] = whole.domains;
          return fields.form(
            RecordField(
              h,
              { texts, words },
              form,
              {
                path: "services",
                value:
                  service !== undefined
                    ? { _tag: "Service", id: service }
                    : domain !== undefined
                      ? { _tag: "Domain", id: domain }
                      : null,
                set: (found) => ({
                  ...whole,
                  services: found?._tag === "Service" ? [found.id] : [],
                  domains: found?._tag === "Domain" ? [found.id] : [],
                }),
              },
              { label: own.item, only: ["Service", "Domain"] },
            ),
            fields.day(
              {
                path: "work.until",
                value: whole.work.until ?? "",
                set: (until) => ({ ...whole, work: { ...whole.work, until } }),
              },
              { label: own.guarantees.until },
            ),
            fields.submit(words.messages.common.add),
          );
        },
      });
    },
  })
  .pipe(Component.provide([WorkOnHoldings.layer, recordQueries, Close.layer]));
