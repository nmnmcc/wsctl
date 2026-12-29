/** What has become of money that moved. A dispute leads to where it is answered. */
import type { Html } from "effect/ui/html";

import { Status } from "#components/Show";
import type { Wording } from "#components/Words";
import type { TransactionEntry } from "#domain/Payments";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { StaffRoute } from "../../routes.ts";

export const PaymentState = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing: { disputes, money, transactions } }: StaffTexts,
  {
    amount,
    dispute,
    isStruck,
    kind,
    returned,
  }: Pick<TransactionEntry, "amount" | "dispute" | "isStruck" | "kind" | "returned">,
) => {
  if (isStruck) return Status(h, "quiet", money.struck);
  if (dispute !== null) {
    return h.a
      .attr("href", StaffRoute.Dispute.href({ params: { id: dispute.id } }))
      .children(Status(h, "bad", disputes.disputed));
  }
  if (returned.amount > 0) {
    return Status(
      h,
      "quiet",
      returned.amount < amount.amount
        ? money.returned(words.format.money(returned))
        : words.messages.vocabulary.invoiceStatus.refunded,
    );
  }
  // What takes something out of the books, or puts it back, moves no money.
  if (kind === "strike" || kind === "restore") return null;
  return Status(h, "good", kind === "payment" ? transactions.directions.in : transactions.directions.out);
};
