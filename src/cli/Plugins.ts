/** The command `plugins`, and those below it: what is there and whether it loads, and how more of them come. */
import { Array, Console, Effect, Path } from "effect";

import type { ModuleName } from "#domain/Modules";
import * as Installed from "#server/plugins/Installed";
import * as Loader from "#server/plugins/Loader";
import * as Scaffold from "#server/plugins/Scaffold";

import { codes, Ended } from "./Ending.ts";

type Read = Pick<Loader.Found, "name" | "origin" | "problems" | "source" | "version">;

const isWell = ({ problems }: Read): boolean => Array.isReadonlyArrayEmpty(problems);

/** Whether it is one of those that load wherever wsctl does. */
const isUsual = (plugin: Read): boolean => plugin.source === "bundled" && isWell(plugin);

/** The lines on the plugins of an installation. Those that come with wsctl are only named if something is wrong. */
export const reportOf = (found: ReadonlyArray<Read>): ReadonlyArray<string> => [
  ...Array.flatMap(found, (plugin) => {
    const { name, origin, problems, source, version } = plugin;
    return isUsual(plugin)
      ? []
      : [
          `${name} ${version} (${source}, ${origin}): ${isWell(plugin) ? "loads" : "cannot be loaded"}`,
          ...Array.map(problems, (problem) => `  ${problem}`),
        ];
  }),
  `Of those that come with wsctl, ${Array.countBy(found, isUsual)} load`,
];

/** Says of each plugin whether it loads, and why not. With one that does not, wsctl would not start. */
export const report = Effect.gen(function* () {
  const found = Loader.found(yield* Installed.all);
  yield* Effect.forEach(reportOf(found), (line) => Console.log(line));
  return Array.some(found, ({ problems }) => Array.isReadonlyArrayNonEmpty(problems))
    ? yield* new Ended({ code: codes.configuration })
    : undefined;
});

export const install = Effect.andThen(Installed.install, report);

export const make = ({ name, ...brings }: Readonly<Record<Scaffold.Kind, boolean>> & { readonly name: ModuleName }) =>
  Effect.gen(function* () {
    const [kind, ...others] = Array.filter(Scaffold.kinds, (one) => brings[one]);
    if (kind === undefined || Array.isReadonlyArrayNonEmpty(others)) {
      return yield* new Ended({
        code: codes.usage,
        says: "Say what it is to bring: one of --authority, --connector, --gateway, --panel and --registrar.",
      });
    }
    const taken = Array.flatMap(Loader.found(yield* Installed.all), (plugin) => [
      plugin.name,
      ...Array.map(plugin.modules, (module): string => module.name),
    ]);
    if (Array.contains(taken, name)) {
      return yield* new Ended({
        code: codes.refused,
        says: `The name ${name} is taken by a plugin that is here already. No two can have the same.`,
      });
    }
    const path = yield* Path.Path;
    const into = yield* Scaffold.make(name, kind, path.resolve(".")).pipe(
      Effect.catchReason("PlatformError", "AlreadyExists", () =>
        Effect.fail(
          new Ended({
            code: codes.refused,
            says: `There is something called ${name} here already.`,
          }),
        ),
      ),
    );
    return yield* Console.log(`${into} has a plugin to go on from. Run pnpm test there.`);
  });
