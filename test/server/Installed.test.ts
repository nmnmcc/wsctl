import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, ConfigProvider, Effect, FileSystem, Path, Record, String, Struct } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { ActorKind } from "#domain/Vocabulary";
import * as Installed from "#server/plugins/Installed";
import * as Loader from "#server/plugins/Loader";
import * as Scaffold from "#server/plugins/Scaffold";

/** What the operator set: the plugins that they want, and where wsctl keeps its files. */
const configured = (WSCTL_PLUGINS: string, WSCTL_DATA_DIR: string) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ WSCTL_DATA_DIR, WSCTL_PLUGINS }));

const loaded = Effect.map(Installed.installed, (candidates) =>
  Array.map(Loader.found(candidates), Struct.pick(["name", "source", "problems"])),
);

/** As npm has a plugin: JavaScript that imports what wsctl gives it, and names it as peers. */
const published = {
  "package.json": `{
    "name": "wsctl-greeter",
    "version": "1.0.0",
    "type": "module",
    "exports": "./index.js",
    "peerDependencies": { "@nmnmcc/wsctl": "~0.1.0", "effect": "^4.2.1" }
  }`,
  "index.js": `
    import { Plugin } from "@nmnmcc/wsctl/plugin";
    import { Effect } from "effect";

    export default Plugin.make({
      name: "greeter",
      texts: { en: { about: "Greets new customers." } },
      provides: {},
      listens: { AccountCreated: () => Effect.void },
    });
  `,
};

/** Runs scripts in a folder. By itself pnpm installs before it runs one, but not where it runs below another pnpm, as here. */
const all = (cwd: string, ...scripts: ReadonlyArray<readonly [string, ...ReadonlyArray<string>]>) =>
  Effect.forEach(
    scripts,
    Effect.fnUntraced(function* (does) {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const run = ChildProcess.make("pnpm", does, { cwd, stdout: "ignore", stderr: "inherit" });
      assert.strictEqual(yield* spawner.exitCode(run), 0, `pnpm ${does[0]}`);
    }),
    { discard: true },
  );

interface Sample {
  readonly file: string;
  readonly code: string;
}

/** Each installs a package, and then has a compiler and the tests of that package run as processes of their own. */
const patience = 180_000;

/** The files that a guide shows, each of which the paragraph before it names last. */
const samplesOf = Effect.fnUntraced(function* (guide: string) {
  const text = yield* FileSystem.FileSystem.use((files) => files.readFileString(`docs/${guide}.md`));
  return Array.flatMap(
    Array.fromIterable(String.matchAll(/^((?:[^\n]+\n)+)\n```ts\n([^]*?)^```$/gm)(text)),
    ([, before = "", code = ""]): ReadonlyArray<Sample> => {
      const named = Array.fromIterable(String.matchAll(/`((?:src|test)\/[\w./-]+\.ts)`/g)(before));
      return Array.map(Array.takeRight(named, 1), ([, file = ""]) => ({ file, code }));
    },
  );
});

/** Writes what a guide shows into a plugin. What is shown a second time has become more. */
const written = (cwd: string, samples: ReadonlyArray<Sample>) =>
  Effect.forEach(
    samples,
    Effect.fnUntraced(function* ({ code, file }) {
      const files = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* files.writeFileString(path.join(cwd, file), code);
    }),
    { discard: true },
  );

layer(NodeServices.layer)("Plugins that are installed", (test) => {
  test.effect("come from npm without the peers that wsctl gives them, and load with those", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const data = yield* files.makeTempDirectoryScoped();
      const source = path.join(data, "source");
      yield* files.makeDirectory(source);
      yield* Effect.forEach(Record.toEntries(published), ([file, text]) =>
        files.writeFileString(path.join(source, file), text),
      );
      const set = configured(`wsctl-greeter@file:${source}`, data);
      yield* set(Installed.install);
      assert.deepStrictEqual(yield* set(loaded), [{ name: "greeter", source: "archive", problems: [] }]);
      assert.isFalse(yield* files.exists(path.join(data, "plugins/node_modules/effect")));
    }),
  );

  test.effect("say what is missing where npm has left the migrations out, as the package does not name them", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const data = yield* files.makeTempDirectoryScoped();
      const source = path.join(data, "source");
      const migrating = {
        "package.json": String.replace('"exports"', '"files": ["index.js"], "exports"')(published["package.json"]),
        "index.js": String.replace("provides:", 'migrations: "./drizzle", provides:')(published["index.js"]),
        "drizzle/0000_first/migration.sql": "SELECT 1;",
      };
      yield* files.makeDirectory(path.join(source, "drizzle/0000_first"), { recursive: true });
      yield* Effect.forEach(Record.toEntries(migrating), ([file, text]) =>
        files.writeFileString(path.join(source, file), text),
      );
      const set = configured(`wsctl-greeter@file:${source}`, data);
      yield* set(Installed.install);
      const [problem = ""] = Array.flatMap(yield* set(loaded), ({ problems }) => problems);
      assert.match(problem, /^There are no migrations in .*drizzle, .* "files" in its package\.json names\.$/);

      // In a folder that somebody works in, they only have not been made yet.
      yield* files.remove(path.join(source, "drizzle"), { recursive: true });
      const [unmade = ""] = Array.flatMap(yield* configured(source, data)(loaded), ({ problems }) => problems);
      assert.strictEqual(
        unmade,
        `It has no migrations in ${path.join(source, "drizzle")} yet. Run \`pnpm migration\` in ${source}, which writes them.`,
      );
    }),
  );

  test.effect("are told in the guide who can have done what they hear of", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const guide = yield* files.readFileString("docs/writing-plugins.md");
      const [row] = yield* Effect.fromOption(String.match(/^\| `actor`, .*$/m)(guide));
      const named = Array.map(Array.fromIterable(String.matchAll(/`(\w+)`/g)(row)), ([, name = ""]) => name);
      assert.sameMembers(named, ["actor", "actorId", ...ActorKind.literals]);
    }),
  );

  test.effect(
    "come out of the first guide as it shows them, and as wsctl writes them by itself",
    () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const parent = yield* files.makeTempDirectoryScoped();
        const cwd = yield* Scaffold.make("loyalty", "bare", parent);
        const shown = yield* samplesOf("first-plugin");
        yield* written(cwd, shown);
        yield* all(cwd, ["install", "--offline"], ["migration"], ["check"], ["test"], ["build"]);
        assert.isTrue(yield* files.exists(path.join(cwd, "dist/index.js")));
        const readIn = (folder: string) =>
          Effect.forEach(shown, ({ file }) => files.readFileString(path.join(folder, file)));
        const another = yield* Scaffold.make("loyalty", "page", yield* files.makeTempDirectoryScoped());
        assert.deepStrictEqual(yield* readIn(cwd), yield* readIn(another));
      }),
    patience,
  );

  test.effect(
    "go on from there as the other guides show it, each beside what is there already",
    () =>
      Effect.gen(function* () {
        const parent = yield* FileSystem.FileSystem.use((files) => files.makeTempDirectoryScoped());
        const cwd = yield* Scaffold.make("loyalty", "page", parent);
        const more = Array.flatten(
          yield* Effect.forEach(["plugin-pages", "plugin-systems", "plugin-looks"], samplesOf),
        );
        yield* written(
          cwd,
          Array.map(more, ({ code }, index) => ({ code, file: `src/more${index}.ts` })),
        );
        yield* all(cwd, ["install", "--offline"], ["check"]);
      }),
    patience,
  );

  test.effect(
    "go on as the guide says, whose samples compile and pass their test",
    () =>
      Effect.gen(function* () {
        const parent = yield* FileSystem.FileSystem.use((files) => files.makeTempDirectoryScoped());
        const cwd = yield* Scaffold.make("counter", "bare", parent);
        yield* written(cwd, yield* samplesOf("writing-plugins"));
        yield* all(cwd, ["install", "--offline"], ["migration"], ["check"], ["test"]);
      }),
    patience,
  );

  for (const kind of [...Scaffold.kinds, "bare"] as const)
    test.effect(
      `begin as a package with one ${kind}, which compiles, passes its tests and loads`,
      () =>
        Effect.gen(function* () {
          const files = yield* FileSystem.FileSystem;
          const parent = yield* files.makeTempDirectoryScoped();
          const cwd = yield* Scaffold.make("our-bank", kind, parent);
          yield* all(cwd, ["install", "--offline"], ["check"], ["test"]);
          assert.deepStrictEqual(yield* configured(cwd, parent)(loaded), [
            { name: "our-bank", source: "directory", problems: [] },
          ]);
        }),
      patience,
    );
});
