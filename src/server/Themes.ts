/** The themes that the pages for customers can wear, and the one that they do. */
import { Array, Effect, Struct } from "effect";

import { Refused } from "#domain/Errors";
import type { ThemeView } from "#domain/Look";
import type { ModuleName } from "#domain/Modules";
import type { Settings } from "#domain/Settings";

import * as Modules from "./Modules.ts";
import type { ThemeModule } from "./modules/Theme.ts";
import { Registry } from "./plugins/Registry.ts";

/** Those whose plugins are on. */
export const list = Effect.gen(function* () {
  const { theme: all } = yield* Registry;
  const on = yield* Effect.filter([...all.values()], ({ plugin }) => Modules.isOn(plugin));
  return Array.map(on, ({ about, label, name, nature, plugin, typeface }) => ({
    ...Struct.omit(nature, ["styles"]),
    name,
    plugin,
    label,
    about,
    hasTypeface: typeface !== null,
  })) satisfies ReadonlyArray<ThemeView>;
}).pipe(Effect.withSpan("Themes.list"));

/** The theme that some rules name. Whoever switches its plugin off has the look of wsctl back at once. */
export const worn = Effect.fn("Themes.worn")(function* ({ theme: name }: Pick<Settings, "theme">) {
  if (name === null) return null;
  const module: ThemeModule | undefined = (yield* Registry).theme.get(name);
  return module !== undefined && (yield* Modules.isOn(module.plugin)) ? module : null;
});

/** What pages and mails are drawn on, if they wear a theme. */
export const groundsOf = (rules: Pick<Settings, "theme">) =>
  Effect.map(worn(rules), (theme) => theme?.nature.grounds ?? null);

/** Refuses the name of a theme that there is not, such as that of a look that was made elsewhere. */
export const requireThere = Effect.fnUntraced(function* (name: ModuleName) {
  const { theme } = yield* Registry;
  return theme.has(name) ? undefined : yield* new Refused({ rule: "theme_missing", detail: name });
});
