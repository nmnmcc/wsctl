/** The reports of plugins, as long as their plugin is on. */
import { Array, DateTime, Effect, Stream, Struct } from "effect";

import { NotFound } from "#domain/Errors";
import { ownDeeds } from "#domain/Hearing";
import { grants, type Permission } from "#domain/Permission";
import type { PluginReportName } from "#domain/Reports";
import type { Span } from "#domain/Spans";

import type { Database } from "./database/Database.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import { BroughtReports } from "./plugins/Loader.ts";
import type { Tallies } from "./Tallies.ts";

const offered = Effect.gen(function* () {
  const all = yield* BroughtReports;
  const plugins = Array.dedupe(Array.map(all, Struct.get("plugin")));
  const on = yield* Effect.filter(plugins, Modules.isOn);
  return Array.filter(all, ({ plugin }) => Array.contains(on, plugin));
});

/** All of them, for the mails and files that name them. */
export const views = Effect.map(offered, Array.map(Struct.get("view")));

/** Those of which somebody may know: what they may see, and everything if they say what others may see. */
export const knownTo = (permissions: ReadonlyArray<Permission>) =>
  Effect.map(
    views,
    Array.filter(({ name }) => grants(permissions, "admins") || grants(permissions, `reports.${name}`)),
  );

/** Those that somebody may see. */
export const seenBy = (permissions: ReadonlyArray<Permission>) =>
  Effect.map(
    views,
    Array.filter(({ name }) => grants(permissions, `reports.${name}`)),
  );

const one = Effect.fnUntraced(function* (name: PluginReportName) {
  return yield* Effect.fromOption(
    Array.findFirst(yield* offered, ({ view }) => view.name === name),
    () => new NotFound(),
  );
});

export const layoutOf = (name: PluginReportName) => Effect.map(one(name), Struct.get("view"));

/** Its rows about some days. */
export const rowsOf = Effect.fnUntraced(function* (name: PluginReportName, days: Span) {
  const { settings, today } = yield* Office;
  const { plugin, rows } = yield* one(name);
  const context = yield* Effect.context<Database | Tallies>();
  return Stream.tapCause(
    rows({ ...days, today, timeZone: DateTime.zoneToString(settings.timeZone) }),
    Modules.lapsed(plugin, `${ownDeeds.report} ${name}`, { customerId: null, request: "" }),
  ).pipe(Stream.provideContext(context));
});
