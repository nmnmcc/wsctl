/** Domains at registries that speak EPP, at which the operator is a registrar. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { epp } from "./Registry.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "epp",
  texts,
  provides: { registrars: { epp } },
});
