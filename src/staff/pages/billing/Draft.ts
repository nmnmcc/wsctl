/**
 * A draft. What the invoice will say is written on its page, which saves itself. Beside it stand whom it is for, until when
 * it is to be paid, and how it is issued.
 */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Switch } from "#components/Control";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Head } from "#components/Record";
import { Facts, spoken } from "#components/Show";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { CustomerId, InvoiceId } from "#domain/Ids";
import { DraftEdit, StaffInvoiceView } from "#domain/Invoices";

import { commands } from "../../Client.ts";
import { Sticking } from "../../CustomerBar.ts";
import { ChosenCustomer, CustomerField, customerQueries } from "../../CustomerField.ts";
import { CustomerLink } from "../../Links.ts";
import { ListProductOffers } from "../../ProductField.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { EditInvoice } from "./EditInvoice.ts";
import { InvoiceActions } from "./InvoiceActions.ts";
import { LineFields } from "./InvoiceFields.ts";
import { InvoiceState } from "./InvoiceState.ts";

class IssueInvoice extends UiHttpApi.CommandService<IssueInvoice>()("staff/IssueInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "issueInvoice",
}) {}

/** How it is issued is no part of what is saved. */
const How = Schema.Struct({ announce: Schema.Boolean, usesCredit: Schema.Boolean });

const DraftForm = Form.about("DraftForm", Schema.Struct({ id: InvoiceId, ...How.fields }), {
  input: Schema.Struct({ ...DraftEdit.fields, customer: CustomerId }),
  command: EditInvoice,
  otherwise: {
    make: ({
      how,
      params,
      payload: edit,
    }: { readonly how: typeof How.Type } & Parameters<typeof EditInvoice.make>[0]) =>
      IssueInvoice.make({ params, payload: { ...how, edit } }),
  },
  args: (payload, { id, ...how }) => ({ params: { id }, payload, how }),
  savesItself: true,
});

const Message = UiSchema.TaggedEnum({
  Saved: { id: InvoiceId },
  Announcing: { isOn: Schema.Boolean },
  UsingCredit: { isOn: Schema.Boolean },
});

const { Invoice: address } = Router.navigable(StaffRoute);

export const Draft = Html.component({
  name: "Draft",
  props: Schema.Struct({ invoice: StaffInvoiceView }),
  model: Schema.Struct({
    announce: Schema.Boolean,
    /** What somebody has said of the credit. Before that it is as for all invoices of the customer. */
    usesCredit: Schema.NullOr(Schema.Boolean),
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  slots: ["title"],
})
  .make({
    init: () => ({ announce: true, usesCredit: null }),
    update: {
      // Another customer has got another draft.
      Saved: ($, { id }) =>
        id === $.props.invoice.id ? $.model : $.run(address.replace({ params: { id } }).pipe(Command.asNoop)),
      Announcing: ($, { isOn }) => ({ ...$.model, announce: isOn }),
      UsingCredit: ($, { isOn }) => ({ ...$.model, usesCredit: isOn }),
    },
    view: (h, { announce, usesCredit }) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document } = messages;
      const { billing, titles } = texts;
      const own = billing.invoice;
      const { invoice } = h.props;
      const { customer, draft, id, lines, taxes, total } = invoice;
      const { currency } = total;
      const credit = draft?.credit.amount ?? Amount.zero;
      const isUsing = usesCredit ?? draft?.usesCredit ?? false;
      const isOfCustomer = draft?.isForOthers !== true;

      return DraftForm(h, {
        key: id,
        props: {
          subject: { id, announce, usesCredit: isUsing },
          initial: {
            customer: customer.id,
            due: invoice.dueOn,
            notes: invoice.notes,
            lines: Array.map(lines, ({ amount, description, id: line, taxable }) => ({
              id: line,
              description,
              amount,
              taxable,
            })),
          },
        },
        onEmit: { Sent: ({ result }) => Message.Saved({ id: result }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const { value } = form.whole;
          const payer = Option.getOrElse(Schema.decodeOption(CustomerId)(value.customer), () => customer.id);
          return h.div.class("stack stack-l").children(
            Head(h, {
              title: h.slots.title,
              state: InvoiceState(h, words, texts, {
                dueOn: invoice.dueOn,
                hold: null,
                isDisputed: false,
                status: "draft",
              }),
              about:
                draft === null
                  ? null
                  : h.span
                      .attr("role", "status")
                      .children(
                        form.savesItself || form.unsaved === 0
                          ? own.savedAt(spoken(words, draft.writtenAt))
                          : common.unsaved(format.count(form.unsaved)),
                      ),
              actions: [
                form.maySend &&
                  form.otherwise !== null &&
                  form.otherwise(
                    Button(h, {
                      label: billing.newInvoice.issue,
                      look: "main",
                      // Whoever gets it now has another draft in a moment, and it is that one that is issued.
                      isOff: form.submission._tag === "Pending" || form.isChanged("customer"),
                    }),
                  ),
                InvoiceActions(h, { props: invoice }),
              ],
            }),
            fields.trouble,
            Sticking(h, customer.id),
            fields.beside(
              h.div.class("form").children(
                h.section.class("stack").children(
                  LineFields(h, h.reads, form, fields.cell("lines"), {
                    currency,
                    language: invoice.language,
                    payer,
                    hint: Array.some(lines, ({ coversTime }) => coversTime) ? own.editHint : undefined,
                  }),
                ),
                h.section.class("stack").children(fields.area(fields.cell("notes"), { label: document.notes })),
              ),
              h.div.class("form").children(
                h.section.class("stack").children(
                  isOfCustomer
                    ? null
                    : CustomerField(h, h.reads, form, fields.cell("customer"), {
                        label: titles.Customer,
                        giver: { id: customer.id, currency },
                      }),
                  fields.day(fields.cell("due"), { label: document.dueOn }),
                  Facts(h, [
                    [titles.Customer, isOfCustomer ? CustomerLink(h, words, visit, customer) : null],
                    [document.currency, currency.code],
                    [
                      texts.catalog.charges.tax,
                      format.list(Array.map(taxes, ({ name, rate }) => `${name} ${format.rate(rate)}`)),
                    ],
                  ]),
                ),
                h.section.class("stack").children(
                  h.h2(billing.newInvoice.issue),
                  credit > 0 &&
                    Switch(h, {
                      label: own.useCredit(format.money({ amount: credit, currency })),
                      isChecked: isUsing,
                      onToggle: (isOn) => Message.UsingCredit({ isOn }),
                    }),
                  ChosenCustomer(h, {
                    props: { chosen: value.customer },
                    view: ({ card }) =>
                      h.div.children(
                        Option.getOrNull(
                          Option.map(AsyncResult.value(card), ({ email }) =>
                            Switch(h, {
                              label: billing.money.mailTo(email),
                              isChecked: announce,
                              onToggle: (isOn) => Message.Announcing({ isOn }),
                            }),
                          ),
                        ),
                      ),
                  }),
                ),
              ),
            ),
          );
        },
      });
    },
  })
  .pipe(Component.provide([customerQueries, ListProductOffers.layer, EditInvoice.layer, IssueInvoice.layer]));
