/** How much there is of what the rules are about, which the pages of the settings say beside them. */
import { Schema } from "effect";

import { Money } from "./Money.ts";
import { SecondStepShares } from "./SecondSteps.ts";

export const SettingsScope = Schema.Struct({
  /** How many administrators and how many customers have set up a second step for signing in. */
  security: SecondStepShares,
  accounts: Schema.Struct({
    /** How many customers get news and offers. */
    readers: Schema.Int,
  }),
  invoices: Schema.Struct({
    /** How many customers have credit, and what all of it is in the default currency. */
    holders: Schema.Int,
    credit: Money,
    /** How many customers have saved a payment method. */
    payers: Schema.Int,
  }),
  services: Schema.Struct({
    /** How many orders wait until staff accept them. */
    pending: Schema.Int,
  }),
  support: Schema.Struct({
    /** How many tickets are not done, and how many of these wait for the staff. */
    open: Schema.Int,
    waiting: Schema.Int,
    /** How many close by themselves within a day unless somebody answers. */
    closing: Schema.Int,
    /** What the next ticket counts as. */
    next: Schema.Int,
  }),
  domains: Schema.Struct({
    /** How many extensions are on sale. */
    extensions: Schema.Int,
    /** How many domains customers have, and how many are on their way to them. */
    live: Schema.Int,
    coming: Schema.Int,
  }),
});
export type SettingsScope = typeof SettingsScope.Type;
