/**
 * What the page of a transfer and the one of an order have in common: where the money goes, and that somebody has said
 * that it is on its way.
 */
import { Array, Option, Schema } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { CodePicture } from "#components/CodePicture";
import { Copyable } from "#components/Copyable";
import { foreign, Prose } from "#components/Prose";
import { QrCode } from "#components/QrCode";
import type { Wording } from "#components/Words";
import { type BankTransfer, codeOf } from "#domain/BankTransfers";
import { PayableId } from "#domain/Ids";
import { GatewayName } from "#domain/Modules";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { partsOf } from "#localization/Transfers";

import { commands, queries } from "../../Client.ts";

export class GetTransfer extends UiHttpApi.QueryService<GetTransfer>()("customer/GetTransfer", {
  ...queries,
  group: "billing",
  endpoint: "transfer",
}) {}
export class AnnounceTransfer extends UiHttpApi.CommandService<AnnounceTransfer>()("customer/AnnounceTransfer", {
  ...commands,
  group: "billing",
  endpoint: "announceTransfer",
}) {}
export class WithdrawTransfer extends UiHttpApi.CommandService<WithdrawTransfer>()("customer/WithdrawTransfer", {
  ...commands,
  group: "billing",
  endpoint: "withdrawTransfer",
}) {}

/** What is paid, and in which way. */
export const Transferred = Schema.Struct({ id: PayableId, gateway: GatewayName });

export const Withdraw = Action.make("WithdrawTransfer", Transferred, {
  command: WithdrawTransfer,
  args: (params) => ({ params }),
});

/**
 * Each part to be copied by itself. What is written on the transfer comes first and is the largest. Beside them is the same
 * for the app of a bank, if there is a code for it.
 */
export const Payee = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing: { invoice: own } }: Pick<CustomerTexts, "billing">,
  transfer: BankTransfer,
) =>
  h.div.class("payee").children(
    h.dl(
      ...Array.map(partsOf(transfer, words), ({ key, name, ...part }) =>
        h.div.key(key).children(h.dt(name), h.dd.children(Copyable(h, { key, props: part }))),
      ),
    ),
    Option.match(codeOf(transfer), {
      onNone: () => null,
      onSome: (code) =>
        h.div
          .class("payee-code")
          .children(
            h.p.class("small faint").children(words.messages.document.transfer.code),
            QrCode(h, { label: words.messages.document.transfer.code, text: code }),
            h.div.class("only-narrow").children(CodePicture(h, { props: { text: code, label: own.transfer.picture } })),
          ),
    }),
  );

/** What the operator says about it besides, if anything. */
export const Remarks = <M>(h: Html.H<M>, words: Wording, { text }: BankTransfer) => {
  const said = words.find(text);
  return said === undefined
    ? null
    : h.div.class("card").attr("lang", foreign(words, said)).children(Prose(h, said.text));
};
