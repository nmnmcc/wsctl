/** Domains at Openprovider. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { openprovider } from "./Openprovider.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "openprovider",
  manual: "https://nmnmcc.github.io/wsctl/docs/integrations/#openprovider",
  texts,
  provides: { registrars: { openprovider } },
});
