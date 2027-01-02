/** QuickBooks Online, a program for accounting that reads invoices from files. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { quickbooks } from "./QuickBooks.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "quickbooks",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#files-for-xero-and-quickbooks",
  texts,
  provides: { exporters: { quickbooks } },
});
