/** The statement with which somebody withdraws from a contract, as its customer makes it and as staff write it down. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import type { ContractPart, RefundWays, WithdrawalStatement } from "#domain/ContractWithdrawals";
import { purchaseName } from "#localization/Purchases";

import { AccountInputs, blankAccount } from "./BankAccount.ts";
import type { Effect } from "./Effects.ts";
import type { Fields } from "./Fields.ts";
import type { Cell } from "./Form.ts";
import type { Wording } from "./Words.ts";

type Written = typeof WithdrawalStatement.Encoded;

export const isOpen = ({ standing }: Pick<ContractPart, "standing">): boolean => standing === "open";

/** From which parts somebody withdraws, if there are several, and where the money goes that nobody can send back from here. */
export const StatementFields = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  { account, parts }: { readonly [Key in keyof Written]: Cell<Written[Key], Whole> },
  open: ReadonlyArray<ContractPart>,
  { transfer }: RefundWays,
) => {
  const { withdrawal: own } = words.messages.document;
  return [
    open.length > 1 &&
      fields.checks(parts, {
        label: own.subject,
        options: Array.map(open, ({ id, refund, what }) => ({
          value: id,
          label: purchaseName(words, what),
          end: words.format.money(refund),
        })),
      }),
    transfer.amount > 0 &&
      fields.switched(account, { label: own.toBank, hint: own.toBankHint, start: blankAccount }, (cell) =>
        AccountInputs(h, words, fields, cell),
      ),
  ] as const;
};

/** What follows from it, for the money and for what runs. */
export const effectsOf = (
  { format, messages: { document } }: Pick<Wording, "format" | "messages">,
  { credit, provider, transfer }: RefundWays,
  toBank: boolean,
): ReadonlyArray<Effect> => {
  const { withdrawal: own } = document;
  return [
    ...(provider.amount > 0 ? [{ icon: "payment" as const, name: own.provider, end: format.money(provider) }] : []),
    ...(transfer.amount > 0
      ? [{ icon: "send" as const, name: toBank ? own.transfer : own.credit, end: format.money(transfer) }]
      : []),
    ...(credit.amount > 0 ? [{ icon: "refund" as const, name: own.credit, end: format.money(credit) }] : []),
    { icon: "delete", name: own.ends },
  ];
};
