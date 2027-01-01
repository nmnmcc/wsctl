/** Mailchimp, whose audience has on it whoever wants news here. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { mailchimp } from "./Mailchimp.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "mailchimp", texts, provides: { mailingLists: { mailchimp } } });
