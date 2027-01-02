/**
 * Makes the styles of the site and its scripts. The manual takes its colours and its parts from wsctl, and the first
 * page has a style of its own. What is in `public` goes along as it is.
 */
import { Array, Effect, FileSystem, HashSet, Path, pipe, String } from "effect";
import { build, type CSSOptions } from "vite";

import { browsers } from "#style/Bundling";
import * as Licenses from "#style/Licenses";

type Visitor = NonNullable<NonNullable<CSSOptions["lightningcss"]>["visitor"]>;

/** The names of all classes in a page. */
export const classesOf = (html: string): HashSet.HashSet<string> =>
  pipe(
    Array.fromIterable(String.matchAll(/\sclass="([^"]*)"/g)(html)),
    Array.flatMap(([, names = ""]) => String.split(" ")(names)),
    HashSet.fromIterable,
  );

/** The search draws itself in the browser. */
const isOfSearch = String.startsWith("pf-");

/** Leaves out the rules for classes that are nowhere. wsctl has a style for every control, and the site needs few of them. */
const only = (classes: HashSet.HashSet<string>): Visitor => ({
  Rule: {
    style: ({ value }) =>
      Array.some(value.selectors, (selector) =>
        Array.every(
          selector,
          (part) => part.type !== "class" || HashSet.has(classes, part.name) || isOfSearch(part.name),
        ),
      )
        ? undefined
        : [],
  },
});

export const style = Effect.fn("Style.style")(function* (directory: string, classes: HashSet.HashSet<string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const here = yield* path.fromFileUrl(new URL("./", import.meta.url));
  const { folders, plugin } = Licenses.noting();
  yield* Effect.promise(() =>
    build({
      configFile: false,
      // Its files stand beside it, and the site may be below any path.
      base: "./",
      publicDir: path.join(here, "public"),
      logLevel: "error",
      plugins: [plugin],
      css: { transformer: "lightningcss", lightningcss: { visitor: only(classes) } },
      build: {
        outDir: directory,
        emptyOutDir: false,
        target: browsers,
        rolldownOptions: {
          input: Array.map(["landing.css", "scene.ts", "manual.css", "weigh.ts", "copy.ts"], (name) =>
            path.join(here, name),
          ),
          output: { assetFileNames: "[name][extname]", entryFileNames: "[name].js" },
        },
      },
    }),
  );
  // The search brings its own scripts, which are no part of this build.
  const search = path.join(here, "../../node_modules/pagefind");
  yield* fs.writeFileString(path.join(directory, Licenses.licensesFile), yield* Licenses.text([...folders, search]));
});
