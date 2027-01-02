/**
 * SEPA direct debits through the operator's own bank. Customers give their mandate on a page of wsctl, which gathers what is
 * due in files that staff hand in at the bank.
 */
import { Gateway, Plugin, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";

import { texts } from "./texts.ts";

export const sepadebit = Gateway.make({
  settings: Schema.Struct({
    creditor: Setting.Line,
    identifier: Setting.Line,
    account: Setting.Line,
    bic: Setting.OptionalLine,
    // Without an agreement it would be 14, and the mandate says this number.
    noticeDays: Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 14 })),
  }),
  means: "debit",
  charges: true,
  open: ({ account, bic, creditor, identifier, noticeDays }) =>
    Effect.succeed({ debits: { creditor: { name: creditor, identifier, number: account, bic }, noticeDays } }),
});

export default Plugin.make({
  name: "sepa-debit",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#sepa-debits-through-your-own-bank",
  texts,
  provides: { gateways: { sepadebit } },
});
