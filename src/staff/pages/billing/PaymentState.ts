/** What has become of money that moved, as far as it is more than that it did. */
import type { Html } from "effect/ui/html";

import { Status } from "#components/Show";
import type { Wording } from "#components/Words";
import type { TransactionEntry } from "#domain/Payments";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

export const PaymentState = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing: { disputes, money } }: StaffTexts,
  { amount, dispute, isStruck, returned }: Pick<TransactionEntry, "amount" | "dispute" | "isStruck" | "returned">,
) => {
  if (isStruck) return Status(h, "quiet", money.struck);
  if (dispute !== null) return Status(h, "bad", disputes.disputed);
  if (returned.amount <= 0) return null;
  return Status(
    h,
    "quiet",
    returned.amount < amount.amount
      ? money.returned(words.format.money(returned))
      : words.messages.vocabulary.invoiceStatus.refunded,
  );
};
