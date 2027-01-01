/** The taxes that somebody pays, in words. */
import { Array } from "effect";

import type { Wording } from "#components/Words";
import type { TaxClassId } from "#domain/Ids";
import { type Policy, saidOf } from "#domain/Tax";

/**
 * Each tax on something of a class with its rate, or that the buyer owes it themselves. Nothing if they pay none. One that
 * a service computes has no rate here.
 */
export const taxesText = (
  { format, messages, translate }: Wording,
  policy: Policy,
  taxClassId: TaxClassId | null = null,
): string | null => {
  if (policy.reverseCharge) return messages.document.reverseCharge;
  const paid = Array.filter(saidOf(policy, { taxable: true, taxClassId }), ({ rate }) => rate === null || rate > 0);
  return Array.isReadonlyArrayEmpty(paid)
    ? null
    : format.list(
        Array.map(paid, ({ name, rate }) =>
          rate === null ? translate(name) : `${translate(name)} ${format.rate(rate)}`,
        ),
      );
};
