/** The form that has an unpaid invoice paid: with a kept payment method, from the credit, or with a link. */
import { Array, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Words } from "#components/Words";
import { Collected, Collection } from "#domain/Collecting";
import { StaffInvoiceView } from "#domain/Invoices";
import { hasEnded, WaysToPay } from "#domain/Payments";
import { Email } from "#domain/Text";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { CollectionEffects, readCollection } from "./MoneyEffects.ts";
import { read } from "./MoneyFields.ts";

class CollectInvoice extends UiHttpApi.CommandService<CollectInvoice>()("staff/CollectInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "collect",
}) {}

const About = Form.about("CollectForm", StaffInvoiceView.fields.id, {
  input: Collection,
  command: CollectInvoice,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Sent = { Sent: { collected: Collected } };
const Message = UiSchema.TaggedEnum(Sent);
const Events = UiSchema.TaggedEnum(Sent);

type Written = typeof Collection.Encoded;

/** What is chosen, by one name for each way. No payment method is called like the others. */
const nameOf = (written: Written): string => (written._tag === "Kept" ? written.payMethodId : written._tag);

export const CollectForm = Html.component({
  name: "CollectPart",
  props: Schema.Struct({
    ...Struct.pick(StaffInvoiceView.fields, ["id", "balance"]),
    ways: WaysToPay,
    email: Email,
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: { Sent: ($, { collected }) => $.emit(Events.Sent({ collected })) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { billing, customers } = texts;
      const own = billing.collecting;
      const { back, balance, email, id, ways } = h.props;
      const { currency } = balance;
      const credit = { amount: ways.credit, currency };

      /** What a way takes at first, which is all that it can. */
      const allWith = (name: string): Written =>
        name === "Link"
          ? { _tag: "Link", announce: true }
          : name === "Credit"
            ? { _tag: "Credit", amount: credit.amount }
            : { _tag: "Kept", payMethodId: name, amount: balance.amount };

      const [usual] = ways.payMethods;
      return About(h, {
        props: {
          subject: id,
          initial: allWith(usual?.id ?? (credit.amount > 0 ? "Credit" : "Link")),
          // The page tells what came of it, as that may be a link.
          success: null,
        },
        onEmit: { Sent: ({ result }) => Message.Sent({ collected: result }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const { whole } = form;
          const written = whole.value;
          return fields.form(
            fields.radios(
              { path: "_tag", value: nameOf(written), set: (name) => whole.set(allWith(name)) },
              {
                label: messages.document.method,
                ends: messages.document.amount,
                options: [
                  // One that has expired is refused by most banks, but not by all.
                  ...Array.map(ways.payMethods, (method) => ({
                    value: method.id,
                    label: hasEnded(method, words.today) ? billing.invoices.ended(method.label) : method.label,
                    end: format.money(balance),
                  })),
                  {
                    value: "Credit",
                    label: customers.fields.credit,
                    end: format.money(credit),
                    isOff: credit.amount === 0,
                  },
                  { value: "Link", label: billing.gathering.link, end: format.money(balance) },
                ],
              },
            ),
            written._tag === "Link"
              ? fields.checkbox(Form.at({ ...whole, value: written }, "announce"), {
                  label: billing.money.mailTo(email),
                })
              : fields.amount(Form.at({ ...whole, value: written }, "amount"), currency, {
                  label: messages.document.amount,
                  hint:
                    written._tag === "Credit"
                      ? billing.money.creditNow(format.money(credit))
                      : billing.money.owing(format.money(balance)),
                }),
            CollectionEffects(h, { props: { id, collection: readCollection(written) } }),
            fields.finish(
              written._tag !== "Link"
                ? own.submit(format.money({ amount: read(written.amount), currency }))
                : written.announce
                  ? own.send
                  : billing.gathering.submit,
              back,
            ),
          );
        },
      });
    },
  })
  .pipe(Component.provide(CollectInvoice.layer));
