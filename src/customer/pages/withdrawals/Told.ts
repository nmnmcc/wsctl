/** What private customers are told of their right to withdraw before they order, and whether an order begins at once. */
import { Array } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { Wording } from "#components/Words";
import type { CartWithdrawal } from "#domain/ContractWithdrawals";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { CustomerRoute } from "../../routes.ts";

interface Asked {
  readonly label: string;
  readonly hint: string;
}

const namesIn = ({ format }: Wording, names: CartWithdrawal["unreserved"]) =>
  Array.isReadonlyArrayEmpty(names) ? null : format.list(Array.map(names, format.host));

/** The new domains that somebody else can still take while an order waits. */
export const Unreserved = <M>(h: Html.H<M>, words: Wording, unreserved: CartWithdrawal["unreserved"]) => {
  const names = namesIn(words, unreserved);
  return names !== null && h.p.class("small").children(words.messages.document.withdrawal.unreserved(names));
};

export const WithdrawalPart = <M, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  words: Wording,
  { withdrawals: own }: CustomerTexts,
  /** Nothing if they have no such right, or if nobody knows yet what they order. */
  told: CartWithdrawal | null,
  /** The box to tick if it is to begin at once. It is empty at first, as nobody but them can say that. */
  box: (labelled: Asked) => C,
) => {
  if (told === null) return null;
  const { format, messages } = words;
  const { document } = messages;
  return h.div
    .key("withdrawal")
    .class("stack")
    .children(
      told.begins !== "free" &&
        box({
          label: document.withdrawal.request,
          hint:
            told.beginsOn === null
              ? own.must
              : own.otherwise(format.day(told.beginsOn), namesIn(words, told.unreserved)),
        }),
      told.keepsSetup && h.p.class("small").children(document.withdrawal.setup),
      h.p
        .class("small")
        .children(
          h.a
            .attrs({ href: CustomerRoute.Withdrawals.href(), target: "_blank" })
            .children(own.days(format.count(told.days))),
        ),
      Array.isReadonlyArrayNonEmpty(told.exempt) &&
        h.p.class("faint small").children(own.exempt(format.list(told.exempt))),
    );
};
