/** Discounts by number: for products, for domains, and for what is ordered at once. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { domains } from "./Domains.ts";
import { orders } from "./Orders.ts";
import { products } from "./Products.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "volume-discounts",
  manual: "https://nmnmcc.github.io/wsctl/docs/billing/#rules-of-your-own",
  texts,
  provides: { deciders: { "product-volume": products, "domain-volume": domains, "order-volume": orders } },
});
