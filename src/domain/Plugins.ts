/** The plugins of an installation, as staff see them, and where their tables are. */
import { Schema, String, Struct } from "effect";

import { EventName } from "./Hooks.ts";
import { AccountKind, ModuleKind, ModuleName, Words } from "./Modules.ts";
import { PluginPage } from "./PluginPages.ts";
import { PluginReportName } from "./Reports.ts";

/**
 * The schema of the tables of a plugin, named after it. A hyphen becomes an
 * underscore, as names of plugins have no underscore, and a word of SQL has no
 * hyphen.
 */
export const schemaOf = (plugin: string): string => String.replaceAll(plugin, "-", "_");

/** Where a plugin comes from: with wsctl, from npm, from an archive that lies elsewhere, or from a directory of the machine. */
export const PluginSource = Schema.Literals(["bundled", "npm", "archive", "directory"]);
export type PluginSource = typeof PluginSource.Type;

const Failures = {
  /** When a call of it failed last, which the log of calls tells about. */
  failedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** How many calls of it have failed within the last 30 days, each time that they were tried again included. */
  failures: Schema.Int,
};

/** A plugin that is loaded. */
export const PluginView = Schema.Struct({
  name: ModuleName,
  source: PluginSource,
  /** Its package, or its directory. */
  origin: Schema.String,
  version: Schema.String,
  /** The newest version at npm, if it is newer, and whether it takes this version of wsctl. */
  newer: Schema.NullOr(Schema.Struct({ version: Schema.String, isFit: Schema.Boolean })),
  about: Words,
  modules: Schema.Array(
    Schema.Struct({
      name: ModuleName,
      kind: ModuleKind,
      label: Words,
      /** What a connector is told of when it has happened. */
      hears: Schema.Array(EventName),
      ...Failures,
    }),
  ),
  reports: Schema.Array(Schema.Struct({ name: PluginReportName, title: Words })),
  /** Its pages, and its sections on the pages of records, with whom each is for. */
  pages: Schema.Array(
    Schema.Struct({ ...Struct.pick(PluginPage.fields, ["name", "title", "on"]), isForStaff: Schema.Boolean }),
  ),
  /** What it adds to the command line, where `wsctl plugins run` runs it. */
  commands: Schema.Array(Schema.Struct({ name: ModuleName, about: Schema.String })),
  /** What it is told of when it has happened, besides what its connectors are told of. */
  hears: Schema.Array(EventName),
  /** How it has dealt with that, and with all else that is asked of itself and not of one of its modules. */
  own: Schema.Struct(Failures),
  /** Whether it is asked for anything. One that is off keeps its settings and tables. */
  enabled: Schema.Boolean,
});
export type PluginView = typeof PluginView.Type;

/** What a plugin that is no longer installed left: its settings and tables, or the settings of one of its modules. */
export const Remains = Schema.Struct({
  kind: Schema.Literals(["plugin", ...AccountKind.literals]),
  name: ModuleName,
});
export type Remains = typeof Remains.Type;

/** The plugins, and what those left that are gone. */
export const PluginsView = Schema.Struct({ plugins: Schema.Array(PluginView), remains: Schema.Array(Remains) });
export type PluginsView = typeof PluginsView.Type;
