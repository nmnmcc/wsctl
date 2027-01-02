/** The commands that plugins add to the program, for whoever runs wsctl. */
import { Effect } from "effect";

import { ownDeeds } from "#domain/Hearing";
import type { ModuleSettings } from "#domain/Modules";

import * as Modules from "./Modules.ts";
import { answering, standing, through } from "./PluginPages.ts";
import type { BroughtCommand } from "./plugins/BroughtPages.ts";
import { BroughtSurfaces } from "./plugins/Loader.ts";

/** Those of the plugins that are on. */
export const all = Effect.flatMap(BroughtSurfaces, ({ commands }) => standing(commands));

/** Runs one, and answers with the lines that it says. The log of calls has it, as it has what a page of a plugin does. */
export const run = Effect.fn("PluginCommands.run")(function* (
  { by, does, fields, name, plugin, settings }: BroughtCommand,
  given: ModuleSettings,
) {
  const told = yield* Modules.accepted({ fields, settings }, given);
  return yield* through(by, does(told)).pipe(
    answering,
    Modules.logged(plugin, `${ownDeeds.run} ${name}`, "", { customerId: null, matters: [] }),
    Effect.withSpan("Plugin.run", { attributes: { plugin, command: name } }),
  );
});
