/** Payments through PayPal, on a page of PayPal, with PayPal accounts kept for renewals if the operator wants. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { paypal } from "./PayPal.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "paypal",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#paypal",
  texts,
  provides: { gateways: { paypal } },
});
