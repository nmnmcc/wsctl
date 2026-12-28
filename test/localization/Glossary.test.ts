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

/** The sentences of the program. Its options and what it is called with are names, and no words. */
const sentencesIn = (source: string): string =>
  pipe(
    textsIn(source),
    Array.filter(String.includes(" ")),
    Array.map(String.replaceAll(/--[a-z-]+/gu, "")),
    Array.join("\n"),
  );

/** The parts of a plugin's texts, each called as a catalog of its language would be. */
const spoken = new RegExp(`^ {2}"?(${Array.join(Language.literals, "|")})"?: `, "mu");
const partsOf = (plugin: string, source: string) =>
  Array.map(Array.chunksOf(Array.drop(String.split(spoken)(source), 1), 2), ([language, texts = ""]) => ({
    file: `${language}/plugins/${plugin}`,
    source: texts,
  }));

/** All that wsctl and what comes with it says, by files that begin with their language. What the program prints is English. */
const sources = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const catalogs = yield* Effect.forEach(["src/localization/catalogs", "src/website/catalogs"], (catalog) =>
    Effect.flatMap(files.readDirectory(catalog, { recursive: true }), (names) =>
      Effect.forEach(Array.filter(names, String.endsWith(".ts")), (file) =>
        Effect.map(files.readFileString(`${catalog}/${file}`), (source) => ({ file, source })),
      ),
    ),
  );
  const program = yield* Effect.forEach(
    ["src/main.ts", ...Array.map(yield* files.readDirectory("src/cli"), (file) => `src/cli/${file}`)],
    (path) => Effect.map(files.readFileString(path), (source) => ({ file: `en/${path}`, source: sentencesIn(source) })),
  );
  // The directory of the templates has none itself.
  const said = yield* files.glob("*/src/texts.ts", { root: "plugins" });
  assert.isNotEmpty(said);
  const plugins = yield* Effect.forEach(said, (path) =>
    Effect.map(files.readFileString(`plugins/${path}`), (source) => partsOf(path, source)),
  );
  return [...Array.flatten(catalogs), ...program, ...Array.flatten(plugins)];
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

  it.effect("are put together by the catalogs, as each language has its own signs between two of them", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      // What is kept of an answer about cookies is read by nobody on a page, and a note has the words of its writer.
      const apart = ["src/customer/OtherMakers.ts", "src/staff/pages/customers/Calling.ts"];
      const pages = yield* Effect.forEach(["src/customer", "src/staff", "src/components", "src/entrance"], (part) =>
        Effect.map(files.readDirectory(part, { recursive: true }), (names) =>
          Array.map(Array.filter(names, String.endsWith(".ts")), (name) => `${part}/${name}`),
        ),
      );
      const glued = yield* Effect.filter(Array.difference(Array.flatten(pages), apart), (path) =>
        Effect.map(files.readFileString(path), (source) =>
          /\}(?:: |, |; )\$\{|join\([^)]*, "(?:, |: |; )"\)/u.test(source),
        ),
      );
      assert.deepStrictEqual(glued, []);
    }),
  );

  it.effect("spell in the manual what people read on the pages as it is spelled there", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const guides = Array.filter(yield* files.readDirectory("docs", { recursive: true }), String.endsWith(".md"));
      assert.isNotEmpty(guides);
      const wrong = yield* Effect.filter(guides, (guide) =>
        Effect.map(files.readFileString(`docs/${guide}`), (text) =>
          /\b(?:[Ee]-mail|[Uu]ser\s+name|[Tt]elephone)/u.test(text),
        ),
      );
      assert.deepStrictEqual(wrong, []);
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
