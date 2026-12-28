/** The statement with which somebody withdraws from a contract, as its customer makes it and as staff write it down. */
import { Array } from "effect";

import * as Amount from "#domain/Amount";
import type { ContractPart, RefundWays, WithdrawalStatement } from "#domain/ContractWithdrawals";
import { purchaseName } from "#localization/Purchases";

import type { Effect } from "./Effects.ts";
import type { Fields } from "./Fields.ts";
import type { Cell } from "./Form.ts";
import type { Wording } from "./Words.ts";

export const isOpen = ({ standing }: Pick<ContractPart, "standing">): boolean => standing === "open";

/** From which parts somebody withdraws, if there are several. */
export const PartsField = <M, Whole extends object>(
  words: Wording,
  fields: Fields<M, Whole>,
  parts: Cell<(typeof WithdrawalStatement.Encoded)["parts"], Whole>,
  open: ReadonlyArray<ContractPart>,
) =>
  open.length > 1 &&
  fields.checks(parts, {
    label: words.messages.document.withdrawal.subject,
    options: Array.map(open, ({ id, refund, what }) => ({
      value: id,
      label: purchaseName(words, what),
      end: words.format.money(refund),
    })),
  });

/** What follows from it, for the money and for what runs. What nobody can send back from here becomes credit. */
export const effectsOf = (
  { format, messages: { document } }: Pick<Wording, "format" | "messages">,
  { credit, provider, transfer }: RefundWays,
): ReadonlyArray<Effect> => {
  const { withdrawal: own } = document;
  const asCredit = Amount.sum(credit.amount, transfer.amount);
  return [
    ...(provider.amount > 0 ? [{ icon: "payment" as const, name: own.provider, end: format.money(provider) }] : []),
    ...(asCredit > 0
      ? [{ icon: "refund" as const, name: own.credit, end: format.money({ ...credit, amount: asCredit }) }]
      : []),
    { icon: "delete", name: own.ends },
  ];
};
