/** How staff have an unpaid invoice paid, and what comes of it. */
import { Schema } from "effect";

import { Positive } from "./Amount.ts";
import { PayMethodId } from "./Ids.ts";
import { PaymentLink } from "./PaymentLinks.ts";
import { Outcome } from "./Payments.ts";

export const Collection = Schema.TaggedUnion({
  /** So much is charged to a payment method that is kept for the customer. */
  Kept: { payMethodId: PayMethodId, amount: Positive },
  /** So much is taken from the credit of the customer. */
  Credit: { amount: Positive },
  /** Anybody who has a link pays all that is left. The customer gets a mail about it if `announce` is set. */
  Link: { announce: Schema.Boolean },
});
export type Collection = typeof Collection.Type;

export const Collected = Schema.TaggedUnion({
  /** The money is in the books already, or the provider will tell of it. */
  Paid: Outcome.fields,
  /** Somebody has to pay with this link. */
  Linked: { link: PaymentLink },
});
export type Collected = typeof Collected.Type;
