/** Spanish for customers: the pages, the emails and the documents. */
import { Language, Plugin } from "@nmnmcc/wsctl/plugin";

import * as customer from "./catalog/customer/index.ts";
import { messages } from "./catalog/index.ts";
import { registryFields } from "./catalog/registryFields.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "spanish",
  texts,
  provides: { languages: { es: Language.make({ messages, registryFields, customer, folder: "src/catalog" }) } },
});
