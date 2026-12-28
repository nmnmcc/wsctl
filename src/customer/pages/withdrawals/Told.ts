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

export const WithdrawalPart = <M, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  { format, messages: { document } }: Wording,
  { withdrawals: own }: CustomerTexts,
  /** Nothing if they have no such right, or if nobody knows yet what they order. */
  told: CartWithdrawal | null,
  /** The box to tick if it is to begin at once. It is empty at first, as nobody but them can say that. */
  box: (labelled: Asked) => C,
) =>
  told !== null &&
  h.div
    .key("withdrawal")
    .class("stack")
    .children(
      told.begins !== "free" &&
        box({ label: document.withdrawal.request, hint: told.begins === "choice" ? own.otherwise : own.must }),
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
