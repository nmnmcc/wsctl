import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, pipe, String } from "effect";

import { Language } from "#domain/Language";

/** Rows of the table in which the glossary says what we do not use: where, what as a regular expression, and what instead. */
const rows = (glossary: string) =>
  pipe(
    glossary,
    String.split("## Words that we do not use"),
    Array.drop(1),
    Array.flatMap(String.split("\n")),
    Array.filter(String.startsWith("| `")),
    Array.map((row) => Array.map(Array.drop(String.split("|")(row), 1), String.trim)),
  );

/** What stands between quotation marks or backticks. The names around it and within are English everywhere. */
const textsIn = (source: string) =>
  Array.map(Array.fromIterable(String.matchAll(/"[^"]*"|`[^`]*`/g)(source)), ([text]) =>
    String.replaceAll(/\$\{[^}]*\}/g, "")(text),
  );

/** The parts of a plugin's texts, each called as a catalog of its language would be. */
const spoken = new RegExp(`^ {2}"?(${Array.join(Language.literals, "|")})"?: `, "mu");
const partsOf = (plugin: string, source: string) =>
  Array.map(Array.chunksOf(Array.drop(String.split(spoken)(source), 1), 2), ([language, texts = ""]) => ({
    file: `${language}/plugins/${plugin}`,
    source: texts,
  }));

/** All that wsctl and what comes with it says, by files that begin with their language. */
const sources = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const catalogs = yield* Effect.forEach(["src/localization/catalogs", "src/website/catalogs"], (catalog) =>
    Effect.flatMap(files.readDirectory(catalog, { recursive: true }), (names) =>
      Effect.forEach(Array.filter(names, String.endsWith(".ts")), (file) =>
        Effect.map(files.readFileString(`${catalog}/${file}`), (source) => ({ file, source })),
      ),
    ),
  );
  // The directory of the templates has none itself.
  const said = yield* files.glob("*/src/texts.ts", { root: "plugins" });
  assert.isNotEmpty(said);
  const plugins = yield* Effect.forEach(said, (path) =>
    Effect.map(files.readFileString(`plugins/${path}`), (source) => partsOf(path, source)),
  );
  return [...Array.flatten(catalogs), ...Array.flatten(plugins)];
});

layer(NodeServices.layer)("The texts", (it) => {
  it.effect("use the words of the glossary", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const unwanted = rows(yield* files.readFileString("GLOSSARY.md"));
      assert.isNotEmpty(unwanted);
      const found = Array.flatMap(yield* sources, ({ file, source }) =>
        pipe(
          unwanted,
          Array.filter(
            ([where = "", word = ""]) =>
              String.startsWith(String.replaceAll("`", "")(where))(file) &&
              Array.some(textsIn(source), (text) => new RegExp(word, "u").test(text)),
          ),
          Array.map(([, word, instead]) => `${file}: ${word} → ${instead}`),
        ),
      );
      assert.deepStrictEqual(found, []);
    }),
  );

  it.effect("never let a line of French begin with a sign that belongs to the word before it", () =>
    Effect.gen(function* () {
      const french = Array.filter(yield* sources, ({ file }) => String.startsWith("fr")(file));
      const found = Array.flatMap(french, ({ source }) =>
        // Only the narrow space that does not break stands there, so that all of them look alike. Code has other quotes.
        Array.filter(
          textsIn(source),
          (text) =>
            !String.includes('"')(String.slice(1, -1)(text)) && /[ \u00a0](?:[:;!?»%](?!\w))|«[^\u202f]/u.test(text),
        ),
      );
      assert.deepStrictEqual(found, []);
    }),
  );
});
