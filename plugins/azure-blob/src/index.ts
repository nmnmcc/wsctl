/** Azure Blob Storage, where files can lie. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { azureBlob } from "./Blobs.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "azure-blob", texts, provides: { fileStores: { "azure-blob": azureBlob } } });
