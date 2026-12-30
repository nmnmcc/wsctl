/** The links with which somebody else can still pay an invoice. Each can be taken back. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { SettingLines } from "#components/Lines";
import { Part } from "#components/Record";
import { Words } from "#components/Words";
import { JointPaymentId } from "#domain/Ids";
import { OpenLink } from "#domain/PaymentLinks";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class WithdrawPaymentLink extends UiHttpApi.CommandService<WithdrawPaymentLink>()("customer/WithdrawPaymentLink", {
  ...commands,
  group: "billing",
  endpoint: "withdrawPaymentLink",
}) {}

const Withdraw = Action.make("WithdrawPaymentLink", JointPaymentId, {
  command: WithdrawPaymentLink,
  args: (id) => ({ params: { id } }),
});

export const OpenLinks = Html.component({
  name: "OpenLinks",
  props: Schema.Struct({ links: Schema.Array(OpenLink) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const own = texts.billing.share;
      return Part(
        h,
        { title: own.open },
        SettingLines(
          h,
          Array.map(h.props.links, ({ id, recipient, until }) => {
            const name = recipient ?? own.anyone;
            const about = own.until(format.day(until));
            const object = words.messages.common.about(name, about);
            return {
              key: id,
              name,
              about,
              end: Withdraw(h, {
                key: id,
                props: {
                  subject: id,
                  label: own.withdraw,
                  look: "text",
                  object,
                  doubt: { question: own.withdrawQuestion, consequence: own.withdrawConsequence },
                  success: own.withdrawn,
                },
              }),
            };
          }),
        ),
      );
    },
  })
  .pipe(Component.provide(WithdrawPaymentLink.layer));
