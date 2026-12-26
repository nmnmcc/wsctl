import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, pipe, String } from "effect";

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

layer(NodeServices.layer)("The catalogs", (it) => {
  it.effect("use the words of the glossary", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const unwanted = rows(yield* files.readFileString("GLOSSARY.md"));
      assert.isNotEmpty(unwanted);
      const found = yield* Effect.forEach(["src/localization/catalogs", "src/website/catalogs"], (catalogs) =>
        Effect.flatMap(files.readDirectory(catalogs, { recursive: true }), (names) =>
          Effect.forEach(Array.filter(names, String.endsWith(".ts")), (file) =>
            Effect.map(files.readFileString(`${catalogs}/${file}`), (source) =>
              pipe(
                unwanted,
                Array.filter(
                  ([where = "", word = ""]) =>
                    String.startsWith(String.replaceAll("`", "")(where))(file) &&
                    Array.some(textsIn(source), (text) => new RegExp(word, "u").test(text)),
                ),
                Array.map(([, word, instead]) => `${file}: ${word} → ${instead}`),
              ),
            ),
          ),
        ),
      );
      assert.deepStrictEqual(Array.flatten(Array.flatten(found)), []);
    }),
  );

  it.effect("never let a line of French begin with a sign that belongs to the word before it", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const directory = "src/localization/catalogs/fr";
      const all = Array.filter(yield* files.readDirectory(directory, { recursive: true }), String.endsWith(".ts"));
      const found = yield* Effect.forEach(
        ["src/website/catalogs/fr.ts", ...Array.map(all, (file) => `${directory}/${file}`)],
        (file) =>
          Effect.map(files.readFileString(file), (source) =>
            // Only the narrow space that does not break stands there, so that all of them look alike. Code has other quotes.
            Array.filter(
              textsIn(source),
              (text) =>
                !String.includes('"')(String.slice(1, -1)(text)) &&
                /[ \u00a0](?:[:;!?»%](?!\w))|«[^\u202f]/u.test(text),
            ),
          ),
      );
      assert.deepStrictEqual(Array.flatten(found), []);
    }),
  );
});
