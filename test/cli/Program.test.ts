import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Config, Effect, FileSystem, Path, Record, String } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import packageJson from "../../package.json" with { type: "json" };
import { ended } from "../support/program.ts";

/** The program of a machine without Docker, run by somebody, among stand-ins for the programs that it calls by name. */
const called = Effect.fnUntraced(function* (
  user: string,
  args: ReadonlyArray<string>,
  standIns: Readonly<Record<string, string>> = {},
) {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* files.makeTempDirectoryScoped();
  yield* Effect.forEach(Record.toEntries({ id: `echo ${user}`, ...standIns }), ([name, script]) =>
    files.writeFileString(path.join(directory, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 }),
  );
  // The manual has a link lead to it.
  const link = path.join(directory, "wsctl");
  yield* files.symlink(path.resolve("bin/wsctl"), link);
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const env = { PATH: `${directory}:${yield* Config.String("PATH")}` };
  return yield* ended(yield* spawner.spawn(ChildProcess.make(link, args, { cwd: directory, env, extendEnv: false })));
}, Effect.scoped);

layer(NodeServices.layer)("The program for a machine without Docker", (test) => {
  test.effect("becomes the user of the service, with every argument as it is", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const { code, out } = yield* called("root", ["install", "--company", "Example Hosting"], {
        sudo: `printf '%s\\n' "$@"`,
      });
      assert.deepStrictEqual(String.split(out, "\n"), [
        "--user=wsctl",
        "--preserve-env=WSCTL_ADMIN_PASSWORD",
        "--",
        path.resolve("bin/wsctl"),
        "install",
        "--company",
        "Example Hosting",
        "",
      ]);
      assert.strictEqual(code, 0);
    }),
  );

  test.effect("does a command as that user from any place", () =>
    Effect.gen(function* () {
      const { code, out } = yield* called("wsctl", ["--version"], { sudo: "exit 1" });
      assert.include(out, packageJson.version);
      assert.strictEqual(code, 0);
    }),
  );

  // Postfix, which runs it for each mail, does not say where the home of the user is.
  test.effect("keeps what Node.js has compiled in the home of that user, whoever calls it", () =>
    Effect.gen(function* () {
      const { code, out } = yield* called("wsctl", ["receive"], { node: `echo "$NODE_COMPILE_CACHE"` });
      assert.match(out, /wsctl\/\.cache\/wsctl\n$/);
      assert.strictEqual(code, 0);
    }),
  );
});
