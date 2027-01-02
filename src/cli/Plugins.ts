/** The command `plugins`, and those below it: what is there and whether it loads, and how more of them come. */
import { Array, Console, Effect, Option, Path, Record, String } from "effect";

import { blankSettings, type Field, type ModuleName } from "#domain/Modules";
import * as PluginCommands from "#server/PluginCommands";
import * as Installed from "#server/plugins/Installed";
import * as Loader from "#server/plugins/Loader";
import * as Scaffold from "#server/plugins/Scaffold";

import { codes, Ended } from "./Ending.ts";
import { strangeIn, unfitIn, writtenAs } from "./Given.ts";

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

export const make = ({
  name,
  ...brings
}: Readonly<Record<(typeof Scaffold.kinds)[number], boolean>> & { readonly name: ModuleName }) =>
  Effect.gen(function* () {
    const [kind = "bare", ...others] = Array.filter(Scaffold.kinds, (one) => brings[one]);
    if (Array.isReadonlyArrayNonEmpty(others)) {
      return yield* new Ended({
        code: codes.usage,
        says: `A new plugin begins with one thing. Say ${Array.join(
          Array.map(Scaffold.kinds, (one) => `--${one}`),
          " or ",
        )}, or nothing for one that brings nothing yet.`,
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

/** What a command is told, how somebody gives it, and what it goes by otherwise. */
const askedFor = ({ choices, hint, input, isRequired, label, name }: Field): string => {
  const values = input._tag === "Flag" ? ["yes", "no"] : input._tag === "Choice" ? input.choices : Array.of("…");
  const meanings = Array.map(Record.toEntries(choices), ([value, { en }]) => `${value}: ${en}`);
  const about = [...(hint === null ? [] : [`${hint.en}`]), ...meanings];
  const otherwise =
    input._tag === "Flag"
      ? ", or else no"
      : input._tag === "Choice"
        ? `, or else ${input.choices[0]}`
        : isRequired
          ? ""
          : ", if there is one";
  return `${label.en}${Array.isReadonlyArrayEmpty(about) ? "" : ` (${Array.join(about, ", ")})`}: --with ${name}=${Array.join(values, "|")}${otherwise}`;
};

/** Says which commands the plugins add that are on, and what each of them asks for. */
export const commands = Effect.gen(function* () {
  const all = yield* PluginCommands.all;
  if (Array.isReadonlyArrayEmpty(all)) return yield* Console.log("No plugin that is on adds a command.");
  return yield* Effect.forEach(
    all,
    ({ about, fields, name, plugin }) =>
      Console.log(
        Array.join([`${plugin} ${name}: ${about}`, ...Array.map(fields, (field) => `  ${askedFor(field)}`)], "\n"),
      ),
    { discard: true },
  );
});

/** Runs a command of a plugin, and prints what it answers. */
export const run = Effect.fnUntraced(function* ({
  command,
  given,
  plugin,
}: {
  readonly plugin: ModuleName;
  readonly command: ModuleName;
  readonly given: Readonly<Record<string, string>>;
}) {
  const found = Array.findFirst(yield* PluginCommands.all, (one) => one.plugin === plugin && one.name === command);
  if (Option.isNone(found)) {
    return yield* new Ended({
      code: codes.refused,
      says: `No plugin that is on is called ${plugin} and has a command ${command}. \`wsctl plugins commands\` says which ones there are.`,
    });
  }
  const { fields } = found.value;
  const strange = strangeIn(fields, given);
  if (Array.isReadonlyArrayNonEmpty(strange)) {
    return yield* new Ended({
      code: codes.usage,
      says: `${command} does not ask for ${Array.join(strange, ", ")}. \`wsctl plugins commands\` says what it does.`,
    });
  }
  const missing = Array.filter(fields, ({ isRequired, name }) => isRequired && String.isEmpty(given[name] ?? ""));
  if (Array.isReadonlyArrayNonEmpty(missing)) {
    return yield* new Ended({
      code: codes.usage,
      says: Array.join([`${command} asks for more:`, ...Array.map(missing, (field) => `  ${askedFor(field)}`)], "\n"),
    });
  }
  const told = Record.fromEntries(
    Array.flatMap(fields, (field) =>
      Option.toArray(
        Option.map(Record.get(given, field.name), (text) => [field.name, writtenAs(field, text)] as const),
      ),
    ),
  );
  const unfit = unfitIn(found.value.settings, told);
  if (Array.isReadonlyArrayNonEmpty(unfit)) {
    return yield* new Ended({
      code: codes.usage,
      says: Array.join(
        Array.flatMap(unfit, ({ expected, name }) => [
          `${command} cannot do anything with ${name}: ${expected}.`,
          ...Array.map(
            Array.filter(fields, (field) => field.name === name),
            (field) => `  ${askedFor(field)}`,
          ),
        ]),
        "\n",
      ),
    });
  }
  const lines = yield* PluginCommands.run(found.value, { ...blankSettings(fields), ...told });
  return yield* Effect.forEach(lines, (line) => Console.log(line), { discard: true });
});
