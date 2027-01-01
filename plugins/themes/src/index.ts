/** Two themes for the pages for customers. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { harbour } from "./Harbour.ts";
import { paper } from "./Paper.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "themes", texts, provides: { themes: { paper, harbour } } });
