/**
 * Stripe, through which customers pay by card or bank account, in its form on the page or on a page of Stripe, and which
 * knows the sales taxes in the United States.
 */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { stripe } from "./Stripe.ts";
import { taxes } from "./Taxes.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "stripe",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#stripe",
  texts,
  provides: { gateways: { stripe }, taxServices: { "stripe-tax": taxes } },
});
