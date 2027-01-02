import { defineConfig } from "vite";

import { browsers, noted, smaller } from "./src/style/Bundling.ts";
import { licensed } from "./src/style/Licenses.ts";

/** Only what runs in browsers is built. The server runs from its sources. */
export default defineConfig({
  publicDir: false,
  // The files name each other by where they lie, as an installation may be below any path.
  base: "./",
  // The packages whose code is in the scripts are not beside them where wsctl is installed, and so neither are their licenses.
  plugins: [smaller, noted, licensed],
  build: {
    outDir: "dist/client",
    manifest: true,
    target: browsers,
    // The server writes the tags for them, with those for the language and the page.
    modulePreload: { polyfill: false },
    rolldownOptions: {
      // The texts of the languages that plugins bring import the last one.
      input: ["src/components/Early.ts", "src/customer/main.ts", "src/staff/main.ts", "src/plugin/Catalog.ts"],
      preserveEntrySignatures: "exports-only",
    },
  },
});
