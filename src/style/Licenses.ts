/**
 * The licenses of the packages that a build takes something from. Whoever gets what was built has no packages, and most
 * licenses want to go along. Vite can list them for the scripts of pages, but leaves out the threads that those start, what
 * is no script, and what a package has from others.
 */
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Array, Effect, FileSystem, MutableHashSet, Option, Order, Path, pipe, Record, Schema, String } from "effect";
import type { Plugin, Rolldown } from "vite";

/** What packages do not say themselves, by the files in `licenses`: some have no text, and some have others within. */
const unsaid: Readonly<Record<string, ReadonlyArray<string>>> = {
  "@electric-sql/pglite": ["PostgreSQL", "ICU", "libxml2", "musl", "Emscripten"],
  brotli: ["brotli", "Apache-2.0"],
  dfa: ["dfa"],
  "drizzle-orm": ["Apache-2.0"],
};

const Description = Schema.fromJsonString(
  Schema.Struct({ name: Schema.String, version: Schema.String, license: Schema.String }),
);

export class Unlicensed extends Schema.TaggedError<Unlicensed, { readonly brand: unique symbol }>()("Unlicensed", {
  packages: Schema.Array(Schema.String),
}) {
  override get message(): string {
    const names = Array.join(this.packages, ", ");
    return `No text of a license is in ${names}. Add it to src/style/licenses, and name it in src/style/Licenses.ts`;
  }
}

/** The folders of the packages that a build took something from. What is ours lies in none. */
const foldersIn = (files: Rolldown.OutputBundle, root: string): ReadonlyArray<string> =>
  pipe(
    Record.values(files),
    Array.flatMap((file) =>
      file.type === "chunk"
        ? file.moduleIds
        : Array.map(file.originalFileNames, (name) => new URL(name, `file://${root}/`).pathname),
    ),
    Array.flatMap((file) => Array.fromNullishOr(/^\0?(\/.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//u.exec(file)?.[1])),
  );

/** The files of a package with licenses. Some have them in folders, and others in those of what they have within. */
const isLicense = (file: string) =>
  /(?:^|\/)(?:copying|licen[cs]e|notice|third[-_]party)[^/]*$/iu.test(file) &&
  !/(?:^|\/)node_modules\/|\.(?:[cm]?[jt]sx?|json|map)$/u.test(file);

/** The licenses of the packages in some folders, as one text. A package that has none ends the build. */
export const text = Effect.fn("Licenses.text")(function* (folders: Iterable<string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const ours = yield* path.fromFileUrl(new URL("./licenses", import.meta.url));
  const filesIn = Effect.fnUntraced(function* (folder: string) {
    const named = Array.filter(yield* fs.readDirectory(folder, { recursive: true }), isLicense);
    return yield* Effect.filter(Array.sort(named, Order.String), (file) =>
      Effect.map(fs.stat(path.join(folder, file)), ({ type }) => type === "File"),
    );
  });
  const readFrom = (folder: string, files: ReadonlyArray<string>) =>
    Effect.forEach(files, (file) =>
      Effect.map(fs.readFileString(path.join(folder, file)), (held) => `${file}\n\n${String.trim(held)}`),
    );
  const packages = yield* Effect.forEach(
    folders,
    Effect.fnUntraced(function* (folder) {
      const description = yield* fs.readFileString(path.join(folder, "package.json"));
      const { license, name, version } = yield* Schema.decodeEffect(Description)(description);
      const added = Option.getOrElse(Record.get(unsaid, name), () => []);
      const texts = [
        ...(yield* readFrom(folder, yield* filesIn(folder))),
        ...(yield* readFrom(
          ours,
          Array.map(added, (each) => `${each}.txt`),
        )),
      ];
      return { title: `${name} ${version}, ${license}`, texts };
    }),
    { concurrency: 16 },
  );
  const silent = Array.filter(packages, ({ texts }) => Array.isReadonlyArrayEmpty(texts));
  if (Array.isReadonlyArrayNonEmpty(silent))
    return yield* new Unlicensed({ packages: Array.map(silent, ({ title }) => title) });
  const rule = String.repeat(80)("=");
  const written = pipe(
    packages,
    // A package is in several folders where it meets others in several versions.
    Array.dedupeWith((one, other) => one.title === other.title),
    Array.sortWith(({ title }) => title, Order.String),
    Array.map(({ texts, title }) => Array.join([`${rule}\n${title}\n${rule}`, ...texts], "\n\n")),
  );
  return `${Array.join(written, "\n\n\n")}\n`;
});

/** The name of the file with the licenses, beside what was built. */
export const licensesFile = "licenses.txt";

/** Adds the licenses to a build. */
export const licensed: Plugin = {
  name: "wsctl:licensed",
  generateBundle: {
    order: "post",
    handler(_, files) {
      return Effect.map(text(foldersIn(files, this.environment.config.root)), (source) => {
        this.emitFile({ type: "asset", fileName: licensesFile, source });
      }).pipe(Effect.provide(NodeServices.layer), Effect.runPromise);
    },
  },
};

/** Notes the packages for what is made by several builds. The threads that a page starts need the plugin as well. */
export const noting = (): { readonly folders: Iterable<string>; readonly plugin: Plugin } => {
  const folders = MutableHashSet.empty<string>();
  return {
    folders,
    plugin: {
      name: "wsctl:noting",
      generateBundle(_, files) {
        for (const folder of foldersIn(files, this.environment.config.root)) MutableHashSet.add(folders, folder);
      },
    },
  };
};
