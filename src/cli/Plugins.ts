/** What `wsctl plugins` says. */
import { Array } from "effect";

import type { Found } from "#server/plugins/Loader";

type Read = Pick<Found, "name" | "origin" | "problems" | "source" | "version">;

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
