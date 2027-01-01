/** What is said in each language that comes with wsctl, also in those that plugins bring. */
import { Array, Option, Record, Result } from "effect";

import { broughtAs, type Language } from "#domain/Language";
import { catalogs } from "#localization/Catalogs";
import type { Messages } from "#localization/Messages";
import type { LanguageKind } from "#plugin/Kinds";
import { isPlugin, type Plugin } from "#plugin/Plugin";
import { bundled } from "#server/plugins/Bundled";

export const brought: ReadonlyArray<readonly [Language, LanguageKind]> = Array.flatMap(
  Array.filter(
    Array.map(bundled, ({ exported }) => Result.getOrNull(exported)),
    isPlugin,
  ),
  ({ provides }: Plugin) =>
    Array.flatMap(Record.toEntries(provides.languages ?? {}), ([name, kind]) =>
      Array.map(Option.toArray(broughtAs(name)), (language) => [language, kind] as const),
    ),
);

export const messagesIn: ReadonlyArray<readonly [Language, Messages]> = [
  ...Record.toEntries(catalogs),
  ...Array.map(brought, ([language, { messages }]) => [language, messages] as const),
];
