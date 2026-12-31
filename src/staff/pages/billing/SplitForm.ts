/** The form that moves lines of a draft to another one, with what both come to then. */
import { Array, pipe, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Words } from "#components/Words";
import { InvoiceId } from "#domain/Ids";
import { InvoiceSplit, StaffInvoiceView } from "#domain/Invoices";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { LinesTotal, summable } from "./LinesTotal.ts";

class SplitInvoice extends UiHttpApi.CommandService<SplitInvoice>()("staff/SplitInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "splitInvoice",
}) {}

const Splitting = Form.about("SplitInvoiceForm", InvoiceId, {
  input: InvoiceSplit,
  command: SplitInvoice,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Sent = { Sent: { id: InvoiceId } };
const Message = UiSchema.TaggedEnum(Sent);
const Events = UiSchema.TaggedEnum(Sent);

export const SplitForm = Html.component({
  name: "SplitForm",
  props: Schema.Struct({ invoice: StaffInvoiceView, back: Schema.String }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: { Sent: ($, { id }) => $.emit(Events.Sent({ id })) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { invoice: own, lines: ownLines } = texts.billing;
      const { back, invoice } = h.props;
      const { currency } = invoice.total;
      const billed = Array.filter(invoice.lines, ({ standing }) => standing === "billed");
      return Splitting(h, {
        props: { subject: invoice.id, initial: { lines: [], due: invoice.dueOn } },
        onEmit: { Sent: ({ result }) => Message.Sent({ id: result }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const lines = fields.cell("lines");
          /** What a part of the lines comes to, once there is one. */
          const part = (title: string, isMoved: boolean) =>
            h.section.class("stack").children(
              h.h3(title),
              LinesTotal(h, {
                props: {
                  currency,
                  part: "sum",
                  input: summable(
                    { _tag: "Customer", id: invoice.customer.id },
                    pipe(
                      billed,
                      Array.filter(({ id }) => Array.contains(lines.value, id) === isMoved),
                    ),
                  ),
                },
              }),
            );
          return fields.form(
            fields.checks(lines, {
              label: ownLines.title,
              options: Array.map(billed, ({ amount, description, id }) => ({
                value: id,
                label: description,
                end: words.format.money({ amount, currency }),
              })),
            }),
            h.div.class("columns").children(part(own.splitting.kept, false), part(own.splitting.made, true)),
            fields.day(fields.cell("due"), { label: own.splitting.due }),
            fields.finish(own.split, back),
          );
        },
      });
    },
  })
  .pipe(Component.provide(SplitInvoice.layer));
