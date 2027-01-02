/** Alipay for merchants in mainland China: its page on computers and on telephones, and refunds. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { alipay } from "./Alipay.ts";
import { texts } from "./texts.ts";

export { alipay } from "./Alipay.ts";

export default Plugin.make({
  name: "alipay",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#alipay",
  texts,
  provides: { gateways: { alipay } },
  migrations: "drizzle",
});
