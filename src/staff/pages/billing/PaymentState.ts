/** What has become of money that moved. A dispute leads to where it is answered. */
import { Array } from "effect";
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
    refunded,
    struck,
  }: Pick<TransactionEntry, "amount" | "dispute" | "isStruck" | "kind" | "refunded" | "struck">,
) => {
  const { format } = words;
  if (isStruck) return Status(h, "quiet", money.struck);
  if (dispute !== null) {
    return h.a
      .attr("href", StaffRoute.Dispute.href({ params: { id: dispute.id } }))
      .children(Status(h, "bad", disputes.disputed));
  }
  if (refunded.amount > 0 && refunded.amount === amount.amount) {
    return Status(h, "quiet", words.messages.vocabulary.invoiceStatus.refunded);
  }
  const gone = [
    ...(refunded.amount > 0 ? [money.refundedPart(format.money(refunded))] : []),
    ...(struck.amount > 0 ? [money.struckPart(format.money(struck))] : []),
  ];
  if (Array.isReadonlyArrayNonEmpty(gone)) return Status(h, "quiet", format.list(gone));
  // What takes something out of the books, or puts it back, moves no money.
  if (kind === "strike" || kind === "restore") return null;
  return Status(h, "good", kind === "payment" ? transactions.directions.in : transactions.directions.out);
};
