/** Brevo, whose list has on it whoever wants news here. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { brevo } from "./Brevo.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "brevo", texts, provides: { mailingLists: { brevo } } });
