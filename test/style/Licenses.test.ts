/** The licenses that go along with what was built from packages. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Path, Record, String } from "effect";

import * as Licenses from "#style/Licenses";

/** Lays down a package with some files, and gives its folder. */
const packed = Effect.fnUntraced(function* (name: string, files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* fs.makeTempDirectoryScoped();
  const all = { "package.json": `{"name":"${name}","version":"1.0.0","license":"MIT"}`, ...files };
  yield* Effect.forEach(
    Record.toEntries(all),
    Effect.fnUntraced(function* ([file, text]) {
      const at = path.join(folder, file);
      yield* fs.makeDirectory(path.dirname(at), { recursive: true });
      yield* fs.writeFileString(at, text);
    }),
  );
  return folder;
});

layer(NodeServices.layer)("The licenses of packages", (it) => {
  it.effect("are written as the packages have them, with those of what they have within", () =>
    Effect.gen(function* () {
      const late = yield* packed("late", { "LICENSE.md": "Keep this.", NOTICE: "Name us.", "README.md": "Read me." });
      const early = yield* packed("early", {
        "LICENSE/LICENSE": "Copy this.",
        "vendor/other/COPYING": "And this.",
        "lib/license.js": "Run this.",
      });
      const text = yield* Licenses.text([late, early, late]);
      const lines = Array.filter(String.split("\n")(text), (line) => /^\w/u.test(line));
      assert.deepStrictEqual(lines, [
        "early 1.0.0, MIT",
        "LICENSE/LICENSE",
        "Copy this.",
        "vendor/other/COPYING",
        "And this.",
        "late 1.0.0, MIT",
        "LICENSE.md",
        "Keep this.",
        "NOTICE",
        "Name us.",
      ]);
    }),
  );

  it.effect("end the build where a package has none, unless wsctl knows its license", () =>
    Effect.gen(function* () {
      const silent = yield* packed("silent", { "README.md": "MIT" });
      const error = yield* Effect.flip(Licenses.text([silent, yield* packed("loud", { LICENSE: "Keep this." })]));
      assert.instanceOf(error, Licenses.Unlicensed);
      assert.include(error.message, "silent 1.0.0");
      assert.notInclude(error.message, "loud");
      assert.include(yield* Licenses.text([yield* packed("drizzle-orm", {})]), "Apache License");
    }),
  );
});
