/** The form that gives money back, of the part that an invoice got or of what none got. */
import { Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { OpenDispute } from "#domain/Disputes";
import { CustomerId, InvoiceId, TransactionId } from "#domain/Ids";
import { Currency } from "#domain/Money";
import { Refund, RefundOutcome } from "#domain/Payments";
import { moduleName } from "#localization/Cells";

import { commands } from "../../Client.ts";
import { ChosenCustomer, customerQueries } from "../../CustomerField.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DisputeNotice } from "./Disputed.ts";
import { readRefund, RefundEffects } from "./MoneyEffects.ts";

class PayBack extends UiHttpApi.CommandService<PayBack>()("staff/PayBack", {
  ...commands,
  group: "staffBilling",
  endpoint: "refund",
}) {}

const About = Form.about("RefundForm", TransactionId, {
  input: Refund,
  command: PayBack,
  needs: "billing.refunds",
  args: (payload, id) => ({ params: { id }, payload }),
});

const Sent = { Sent: { outcome: RefundOutcome } };
const Message = UiSchema.TaggedEnum(Sent);
const Events = UiSchema.TaggedEnum(Sent);

type Way = (typeof Refund.Encoded)["way"];
const ways: Readonly<Record<Way["_tag"], Way>> = {
  Credit: { _tag: "Credit" },
  Gateway: { _tag: "Gateway" },
  External: { _tag: "External", reference: "" },
};

export const RefundForm = Html.component({
  name: "RefundPart",
  props: Schema.Struct({
    id: TransactionId,
    customerId: CustomerId,
    gateway: Schema.String,
    refundable: Amount.Amount,
    /** What the processor kept of the whole payment. */
    fee: Amount.Amount,
    currency: Currency,
    /** The invoice that gives its part back, if one got it. */
    invoiceId: Schema.NullOr(InvoiceId),
    /** Whether that is paid, so that a credit note is written over what goes back. Otherwise it is owed as before. */
    isPaid: Schema.Boolean,
    /** The dispute about the payment, which gives the same money back if it is lost. */
    dispute: Schema.NullOr(OpenDispute),
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: { Sent: ($, { outcome }) => $.emit(Events.Sent({ outcome })) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const { document } = words.messages;
      const { money, refunding } = texts.billing;
      const { back, currency, customerId, dispute, fee, gateway, id, invoiceId, isPaid, refundable } = h.props;
      const isOfInvoice = invoiceId !== null;
      // Money that was transferred to the account of the operator can only be sent back from there.
      const named = words.naming.modules[gateway];
      const canSend = named?.kind === "gateway" && named.means !== "transfer";
      const written = (email: string) =>
        About(h, {
          props: {
            subject: id,
            initial: {
              amount: refundable,
              // Whoever refunds something means the money, unless they say otherwise.
              way: canSend ? ways.Gateway : isOfInvoice ? ways.Credit : ways.External,
              ...(isOfInvoice ? { invoiceId } : {}),
              reason: "",
              notify: true,
            },
            // The page tells of it, as only it can lead to the credit note.
            success: null,
          },
          onEmit: { Sent: ({ result }) => Message.Sent({ outcome: result }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const way = fields.cell("way");
            // What is meant, as soon as that is an amount.
            const refund = readRefund(form.whole.value);
            const kind: Form.Cell<Way["_tag"], typeof Refund.Encoded> = {
              path: "way",
              value: way.value._tag,
              set: (tag) => way.set(ways[tag]),
            };
            return fields.form(
              dispute !== null && DisputeNotice(h, h.reads, dispute, true),
              fields.amount(fields.cell("amount"), currency, {
                label: document.amount,
                hint: refunding.most(format.money({ amount: refundable, currency })),
              }),
              // What no invoice got and no processor took can only be noted.
              (isOfInvoice || canSend) &&
                fields.segments(kind, {
                  label: refunding.way,
                  options: [
                    ...(canSend ? [{ value: "Gateway" as const, label: moduleName(gateway, words.naming) }] : []),
                    ...(isOfInvoice ? [{ value: "Credit" as const, label: money.asCreditNow }] : []),
                    { value: "External" as const, label: refunding.done },
                  ],
                }),
              way.value._tag === "Gateway" && Notice(h, "warn", refunding.gatewayHint),
              way.value._tag === "External" && h.p(refunding.externalHint),
              way.value._tag === "External" &&
                fields.text(Form.at({ ...way, value: way.value }, "reference"), {
                  label: document.reference,
                  hint: canSend ? refunding.referenceHint : undefined,
                }),
              isOfInvoice && fields.text(fields.cell("reason"), { label: refunding.reason }),
              fields.checkbox(fields.cell("notify"), { label: money.mailTo(email) }),
              RefundEffects(h, {
                props: {
                  id,
                  refund,
                  fee: way.value._tag === "Gateway" && fee > 0 ? { amount: fee, currency } : null,
                  isPaid,
                },
              }),
              fields.finish(
                refund === null ? refunding.title : refunding.pay(format.money({ amount: refund.amount, currency })),
                back,
              ),
            );
          },
        });
      return ChosenCustomer(h, {
        props: { chosen: customerId },
        view: ({ card }) => h.div.children(Loaded(h, words, card, ({ email }) => written(email))),
      });
    },
  })
  .pipe(Component.provide([PayBack.layer, customerQueries]));
