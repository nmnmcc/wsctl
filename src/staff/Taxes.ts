/** The taxes that somebody pays, in words. */
import { Array } from "effect";

import type { Wording } from "#components/Words";
import type { Policy } from "#domain/Tax";

/** Each tax with its rate, or that the buyer owes it themselves. Nothing if they pay none. */
export const taxesText = (
  { format, messages, translate }: Wording,
  { reverseCharge, tax1, tax2 }: Pick<Policy, "reverseCharge" | "tax1" | "tax2">,
): string | null => {
  if (reverseCharge) return messages.document.reverseCharge;
  const paid = Array.filter([tax1, tax2], ({ rate }) => rate > 0);
  return Array.isReadonlyArrayEmpty(paid)
    ? null
    : format.list(Array.map(paid, ({ name, rate }) => `${translate(name)} ${format.rate(rate)}`));
};
