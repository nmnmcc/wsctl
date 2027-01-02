/** The form with which somebody who has said that they make a transfer pays in another way after all. */
import { Array, Option, Schema, Struct } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Words } from "#components/Words";
import { Money } from "#domain/Money";
import { WaysToPay } from "#domain/Payments";

import { Texts } from "../../Texts.ts";
import { Transferred, WithdrawTransfer } from "./Transferring.ts";
import { waysIn } from "./Ways.ts";

/** What stands for the credit among the ways, none of which is called like that. */
const fromCredit = "credit";

const Body = Form.about("OtherWayForm", Transferred, {
  input: Schema.Struct({ way: Schema.String }),
  command: WithdrawTransfer,
  args: (_, params) => ({ params }),
});

const Message = UiSchema.TaggedEnum({ Chosen: { way: Schema.String } });
const Events = UiSchema.TaggedEnum({ Chosen: { way: Schema.String } });

export const OtherWay = Html.component({
  name: "OtherWay",
  props: Schema.Struct({
    /** What is paid, and the transfer that is waited for. */
    subject: Transferred,
    balance: Money,
    ways: WaysToPay,
    /** The page that this is in front of. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: { Chosen: ($, { way }) => $.emit(Events.Chosen({ way })) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { back, balance, subject, ways } = h.props;
      const options = [
        ...Array.map(waysIn(words, ways), Struct.pick(["value", "label", "end"])),
        ...(ways.credit > 0
          ? [
              {
                value: fromCredit,
                label: texts.billing.credit.balance,
                end: words.format.money({ ...balance, amount: ways.credit }),
              },
            ]
          : []),
      ];
      return Body(h, {
        props: {
          subject,
          initial: { way: Option.match(Array.head(options), { onNone: () => "", onSome: Struct.get("value") }) },
          success: null,
        },
        onEmit: { Sent: ({ values }) => Message.Chosen({ way: values.way }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            fields.radios(fields.cell("way"), { label: words.messages.document.method, options }),
            fields.finish(texts.orders.otherWay, back),
          );
        },
      });
    },
  })
  .pipe(Component.provide(WithdrawTransfer.layer));
