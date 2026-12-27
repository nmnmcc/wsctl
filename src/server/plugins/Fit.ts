/** Whether a plugin is made for this version of wsctl, as its package says. */
import { Option, Result, Schema, SemVer, SemVerRange } from "effect";

import packageJson from "../../../package.json" with { type: "json" };

export const Peers = Schema.Struct({
  peerDependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

/** Why the plugin does not fit this version of wsctl, if it does not. */
export const unfit = ({ peerDependencies }: typeof Peers.Type): Option.Option<string> => {
  const range = peerDependencies?.["@nmnmcc/wsctl"];
  if (range === undefined) return Option.some("It does not name @nmnmcc/wsctl among its peer dependencies.");
  return Result.match(SemVerRange.parse(range), {
    onFailure: ({ message }) =>
      Option.some(`It names the versions of @nmnmcc/wsctl that it works with wrong: ${message}`),
    onSuccess: (wanted) =>
      SemVerRange.matches(wanted, SemVer.parseUnsafe(packageJson.version))
        ? Option.none()
        : Option.some(`It wants @nmnmcc/wsctl ${range}, and this is ${packageJson.version}.`),
  });
};
