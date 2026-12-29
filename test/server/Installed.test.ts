import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, ConfigProvider, Effect, FileSystem, Path, Record, String, Struct } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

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

  test.effect("go on as the guide says, whose samples compile and pass their test", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const guide = yield* files.readFileString("docs/plugins.md");
      const samples = Array.map(
        Array.fromIterable(String.matchAll(/^```ts\n([^]*?)^```$/gm)(guide)),
        ([, code = ""]) => code,
      );
      const sampleWith = (words: string) => Effect.fromOption(Array.findFirst(samples, String.includes(words)));
      const parent = yield* files.makeTempDirectoryScoped();
      const cwd = yield* Scaffold.make("counter", "gateway", parent);
      const parts = {
        "src/index.ts": "provides: { gateways: { counter } } });",
        "src/texts.ts": "export const texts = Plugin.texts({",
        "src/tables.ts": 'Tables.schema("counter")',
        "src/crm.ts": "export const crm = Connector.make({",
        "src/charges.ts": "export const charges = Report.make({",
        "test/index.test.ts": '("Counter", (it) => {',
      };
      yield* Effect.forEach(Record.toEntries(parts), ([file, words]) =>
        Effect.flatMap(sampleWith(words), (code) => files.writeFileString(path.join(cwd, file), code)),
      );
      yield* all(cwd, ["install", "--offline"], ["migration"], ["check"], ["test"], ["build"]);
      assert.isTrue(yield* files.exists(path.join(cwd, "dist/index.js")));
    }),
  );

  for (const kind of Scaffold.kinds)
    test.effect(`begin as a package with one ${kind}, which compiles, passes its tests and loads`, () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const parent = yield* files.makeTempDirectoryScoped();
        const cwd = yield* Scaffold.make("our-bank", kind, parent);
        yield* all(cwd, ["install", "--offline"], ["check"], ["test"]);
        assert.deepStrictEqual(yield* configured(cwd, parent)(loaded), [
          { name: "our-bank", source: "directory", problems: [] },
        ]);
      }),
    );
});
