/** An invoice that nobody got, on which staff see how theirs look before there are any: a month of hosting with their own taxes. */
import { Effect } from "effect";

import * as Amount from "#domain/Amount";
import { write } from "#domain/Numbering";
import * as Tax from "#domain/Tax";

import { standard } from "./Currencies.ts";
import { Office } from "./Operation.ts";
import { unknown } from "./Shoppers.ts";
import * as Taxes from "./Taxes.ts";
import type { Wording } from "./Wording.ts";

/** The same number of the smallest unit in every currency is a likely price: 20 euros as well as 2000 yen. */
export const priced = (whole: number): Amount.Amount => Amount.Amount.make(whole * 100);

/** Its buyer is at home where the operator is, and buys for themselves. */
export const sample = Effect.fn("SampleInvoices.sample")(function* ({
  messages,
  translate,
}: Pick<Wording, "messages" | "translate">) {
  const { settings, today } = yield* Office;
  const { code, decimals } = yield* standard;
  const policy = (yield* Taxes.now).policyFor(unknown);
  const line = { amount: priced(20), taxable: true, taxClassId: null };
  const totals = Tax.compute(policy, Tax.settle(policy, [line], null));
  return {
    number: write(settings.invoiceNumbers, 1024, today),
    product: messages.mail.sample.product,
    currency: { code, decimals },
    price: line.amount,
    subtotal: totals.subtotal,
    taxes: Tax.charges(totals, translate),
    taxInclusive: policy.inclusive,
    total: totals.total,
  };
});
export type Sample = Effect.Success<ReturnType<typeof sample>>;
