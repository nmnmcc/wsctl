/** What stands on a transfer, part by part: the same on a page, on paper and in a mail. */
import { Array, pipe } from "effect";

import { type BankTransfer, copied, grouped, hasIban } from "#domain/BankTransfers";
import type { Money } from "#domain/Money";

import type { Messages } from "./Messages.ts";
import type { Words } from "./Words.ts";

/** What is written on the transfer comes first, since the operator finds the money by it. What is not known is left out. */
export const partsOf = (
  { amount, payee, reference }: Pick<BankTransfer, "payee" | "reference"> & { readonly amount: Money | null },
  { format, messages: { document } }: Pick<Words<Pick<Messages, "document">>, "format" | "messages">,
) =>
  pipe(
    [
      { key: "reference", name: document.transfer.reference, text: reference, copied: reference },
      ...(amount === null
        ? []
        : [{ key: "amount", name: document.amount, text: format.money(amount), copied: format.amount(amount) }]),
      ...(payee === null
        ? []
        : [
            { key: "holder", name: document.transfer.holder, text: payee.holder, copied: payee.holder },
            {
              key: "number",
              name: hasIban(payee) ? document.transfer.iban : document.transfer.account,
              text: grouped(payee.number),
              copied: copied(payee.number),
            },
            { key: "bic", name: "BIC", text: payee.bic, copied: payee.bic },
            { key: "bank", name: document.transfer.bank, text: payee.bank, copied: payee.bank },
          ]),
    ],
    Array.filter(({ text }) => text !== ""),
  );
