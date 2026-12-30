/** The one-time codes of YubiKeys as a second step of signing in. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { texts } from "./texts.ts";
import { yubikey } from "./YubiKey.ts";

export default Plugin.make({ name: "yubikey", texts, provides: { secondSteps: { yubikey } } });
