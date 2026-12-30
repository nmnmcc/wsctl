/**
 * What the plugins of the installation bring. `wsctl migrate` has these tables say what is installed, and wsctl starts only
 * while they do.
 *
 * Some drivers are named by records, and have a table for each kind. Every record that wsctl acts upon refers to
 * them, so the database holds no driver that is not there. And as nothing goes
 * with a driver by itself, none can go before somebody has decided what becomes of
 * all that names it. What is only history, such as the log of calls and the
 * transactions, keeps the bare name.
 */
import { primaryKey, snakeCase, text } from "drizzle-orm/pg-core";

import type { ModuleKind, ModuleName } from "#domain/Modules";

const drivers = <Kind extends string>(kind: Kind) =>
  snakeCase.table(kind, {
    name: text().$type<ModuleName>().primaryKey(),
    /** The plugin that brings it. */
    plugin: text().$type<ModuleName>().notNull(),
  });

export const panels = drivers("panels");
export const registrars = drivers("registrars");
export const gateways = drivers("gateways");
export const accessPoints = drivers("access_points");
export const fileServices = drivers("file_services");
export const stepServices = drivers("step_services");

/**
 * What else does something for as long as it is on, though no record names it: the drivers of the other kinds, and the plugins
 * that listen for what happens by themselves. Only by this can wsctl tell that something is gone which was there.
 */
export const broughtParts = snakeCase.table(
  "brought_parts",
  {
    kind: text()
      .$type<
        Exclude<ModuleKind, "accessPoint" | "fileStore" | "gateway" | "panel" | "registrar" | "secondStep"> | "plugin"
      >()
      .notNull(),
    name: text().$type<ModuleName>().notNull(),
    plugin: text().$type<ModuleName>().notNull(),
  },
  ({ kind, name }) => [primaryKey({ columns: [kind, name] })],
);
