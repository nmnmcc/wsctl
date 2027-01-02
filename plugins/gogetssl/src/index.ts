/** Certificates for websites from GoGetSSL. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { gogetssl } from "./GoGetSSL.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "gogetssl", texts, provides: { certificateSuppliers: { gogetssl } } });
