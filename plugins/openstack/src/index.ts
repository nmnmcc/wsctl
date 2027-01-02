/** Clouds of OpenStack. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { openstack } from "./OpenStack.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "openstack", texts, provides: { panels: { openstack } } });
