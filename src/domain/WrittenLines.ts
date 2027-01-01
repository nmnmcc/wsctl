/** Lines while staff write them, before they are an invoice or a quote. */
import { Schema } from "effect";

import { Amount } from "./Amount.ts";
import { Recurring } from "./Cycle.ts";
import { CustomerId, ProductId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Deposit, DividedDeposit } from "./Quotes.ts";
import { Shares, Taxable } from "./Tax.ts";
import { CountryCode, CurrencyCode } from "./Text.ts";

/** Lines that staff write for an invoice or a quote, and who is to pay them. */
export const LinesInput = Schema.Struct({
  payer: Schema.TaggedUnion({
    Customer: { id: CustomerId },
    /** Somebody without an account, as far as it is known where they are. Without that, they are where the operator is. */
    Prospect: {
      address: Schema.NullOr(Schema.Struct({ country: CountryCode, area: Schema.String })),
      taxId: Schema.String.check(Schema.isMaxLength(100)),
      language: Language,
      currency: CurrencyCode,
    },
  }),
  /** What of a quote is due as soon as it is accepted, if that is not all of it. */
  deposit: Schema.NullOr(Deposit),
  lines: Schema.Array(
    Schema.Struct({
      amount: Amount,
      ...Taxable.fields,
      /** What it sells that renews, and what each further period of that costs in the list. */
      renewal: Schema.optionalKey(Schema.Struct({ productId: ProductId, cycle: Recurring, amount: Amount })),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(200)),
});
export type LinesInput = typeof LinesInput.Type;

/** What some lines come to with the taxes of today. */
export const LinesSum = Schema.Struct({
  ...Shares.fields,
  total: Amount,
  deposit: DividedDeposit,
  /** Whether all of that will rather be other amounts, as a service computes the taxes and the exact address is not known. */
  isEstimate: Schema.Boolean,
  /** What is paid for each further period of all that renews in the same cycle, with what the payer pays less by then. */
  renewals: Schema.Array(
    Schema.Struct({
      cycle: Recurring,
      total: Amount,
      /** Whether it will rather be another amount, as a service is asked for the taxes each time. */
      isEstimate: Schema.Boolean,
    }),
  ),
});
export type LinesSum = typeof LinesSum.Type;
