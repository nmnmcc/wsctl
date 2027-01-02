/** Azure Blob Storage, where files can lie. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { azureBlob } from "./Blobs.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "azure-blob",
  manual: "https://nmnmcc.github.io/wsctl/docs/operating/#where-files-are-kept",
  texts,
  provides: { fileStores: { "azure-blob": azureBlob } },
});
