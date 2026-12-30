/** Lines while staff write them, before they are an invoice or a quote. */
import { Schema } from "effect";

import { Amount } from "./Amount.ts";
import { CustomerId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Deposit, DividedDeposit } from "./Quotes.ts";
import { Shares, Taxable } from "./Tax.ts";
import { CountryCode } from "./Text.ts";

/** Lines that staff write for an invoice or a quote, and who is to pay them. */
export const LinesInput = Schema.Struct({
  payer: Schema.TaggedUnion({
    Customer: { id: CustomerId },
    /** Somebody without an account, as far as it is known where they are. Without that, they are where the operator is. */
    Prospect: {
      address: Schema.NullOr(Schema.Struct({ country: CountryCode, area: Schema.String })),
      taxId: Schema.String.check(Schema.isMaxLength(100)),
      language: Language,
    },
  }),
  /** What of a quote is due as soon as it is accepted, if that is not all of it. */
  deposit: Schema.NullOr(Deposit),
  lines: Schema.Array(Schema.Struct({ amount: Amount, ...Taxable.fields })).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(200),
  ),
});
export type LinesInput = typeof LinesInput.Type;

/** What some lines come to with the taxes of today. */
export const LinesSum = Schema.Struct({
  ...Shares.fields,
  total: Amount,
  deposit: DividedDeposit,
});
export type LinesSum = typeof LinesSum.Type;
