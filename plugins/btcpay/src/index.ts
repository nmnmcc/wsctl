/** BTCPay Server, which the operator runs to be paid in Bitcoin without anybody in between. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { btcpay } from "./BtcPay.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "btcpay",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#btcpay-server",
  texts,
  provides: { gateways: { btcpay } },
});
