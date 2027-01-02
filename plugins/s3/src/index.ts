/** Object stores that speak the API of Amazon S3, where files can lie. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { s3 } from "./S3.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "s3",
  manual: "https://nmnmcc.github.io/wsctl/docs/operating/#where-files-are-kept",
  texts,
  provides: { fileStores: { s3 } },
});
