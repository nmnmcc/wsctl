/** The bank account of a customer to which money is sent. */
import type { Html } from "effect/ui/html";

import type { PayoutAccount } from "#domain/Payouts";

import type { Fields } from "./Fields.ts";
import * as Form from "./Form.ts";
import type { Wording } from "./Words.ts";

export const blankAccount: typeof PayoutAccount.Encoded = { holder: "", number: "", bank: "", bic: "" };

export const AccountInputs = <M, Whole extends object>(
  h: Html.H<M>,
  { messages: { document } }: Pick<Wording, "messages">,
  fields: Fields<M, Whole>,
  account: Form.Cell<typeof PayoutAccount.Encoded, Whole>,
) => {
  const { bank, holder, number } = document.transfer;
  return h.div
    .key("account")
    .class("stack")
    .children(
      fields.text(Form.at(account, "holder"), { label: holder }),
      fields.text(Form.at(account, "number"), { label: number }),
      fields.text(Form.at(account, "bic"), { label: "BIC" }),
      fields.text(Form.at(account, "bank"), { label: bank }),
    );
};
