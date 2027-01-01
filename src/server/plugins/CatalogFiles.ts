/**
 * The files of a language that a plugin brings, as browsers load them. They are written in TypeScript or JavaScript, and
 * a browser gets them one by one without their types, so there is nothing to build before a language can be used.
 */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Only Node.js takes types away without a compiler.
import { stripTypeScriptTypes } from "node:module";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Files are imported by their address.
import { pathToFileURL } from "node:url";

import { Array, Effect, FileSystem, Predicate, String } from "effect";

import { told } from "./Loader.ts";

/** What a text may import besides the other files of its language. */
const helper = "@nmnmcc/wsctl/plugin/catalog";

/** Where a file imports something, or hands it on, with its name in the last group. */
const importing = /^\s*(?:import|export)\b(?:[^"';]*?\bfrom)?\s*(["'])([^"']+)\1/gm;

/** The pages of which a language has the texts. */
export type Side = "customer" | "staff";

/** What a browser loads for the texts of a side. */
export interface Scripts {
  /** The one that it begins with, which imports the others. */
  readonly entry: string;
  /** Each by its path in the folder, without its types. */
  readonly all: ReadonlyMap<string, string>;
}

const read = Effect.fnUntraced(function* (folder: string, name: string) {
  const files = yield* FileSystem.FileSystem;
  const text = yield* files.readFileString(`${folder}/${name}`);
  return String.endsWith(".ts")(name)
    ? yield* Effect.try({ try: () => stripTypeScriptTypes(text), catch: told })
    : text;
});

/** The scripts with the texts of a side, or what is wrong with them. */
export const scriptsOf = Effect.fnUntraced(function* (folder: string, side: Side) {
  const files = yield* FileSystem.FileSystem;
  const entry = yield* Effect.findFirst(
    Array.map([".ts", ".js", ".mjs"], (ending) => `${side}/index${ending}`),
    (name) => files.exists(`${folder}/${name}`),
  ).pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.mapError(() => `There is no ${side}/index.ts in ${folder}, from which browsers load texts.`),
  );
  const all = new Map<string, string>();
  const follow = (name: string): Effect.Effect<void, string, FileSystem.FileSystem> =>
    Effect.gen(function* () {
      if (all.has(name)) return;
      const script = yield* Effect.mapError(
        read(folder, name),
        (cause) => `${folder}/${name} cannot be read: ${told(cause)}`,
      );
      all.set(name, script);
      const wanted = Array.map(Array.fromIterable(String.matchAll(importing)(script)), ([, , one = ""]) => one);
      yield* Effect.forEach(
        Array.filter(wanted, (one) => one !== helper),
        (one) =>
          String.startsWith(".")(one)
            ? follow(String.slice(1)(new URL(one, `https://catalog/${name}`).pathname))
            : Effect.fail(
                `${folder}/${name} imports "${one}". Browsers load it, so it can only import ${helper} and files of its folder.`,
              ),
      );
    });
  yield* follow(entry);
  return { entry, all } satisfies Scripts;
});

const helped = /(\bfrom\s*)(["'])@nmnmcc\/wsctl\/plugin\/catalog\2/g;

/** A script that imports what helps with texts from where the browser finds it. */
export const importingFrom = (script: string, address: string): string =>
  String.replaceAll(helped, `$1$2${address}$2`)(script);

/** Whether the file of a side has the texts that the plugin gives for it, and not others. */
export const isSame = Effect.fnUntraced(function* (folder: string, name: string, texts: unknown) {
  const module = yield* Effect.tryPromise({
    try: (): Promise<unknown> => import(pathToFileURL(`${folder}/${name}`).href),
    catch: (cause) => `${folder}/${name} cannot be imported: ${told(cause)}`,
  });
  return Predicate.hasProperty(module, "texts") && module.texts === texts;
});
