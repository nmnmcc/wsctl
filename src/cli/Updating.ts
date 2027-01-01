/** The commands that take an installation to the version of wsctl that they come with, and back to the one before. */
import { Console, Effect, Match, Path } from "effect";

import * as Variables from "#server/Variables";
import * as Versions from "#server/Versions";

import { format } from "./Answering.ts";
import * as Asking from "./Asking.ts";
import { codes, Ended } from "./Ending.ts";

const placeOf = Effect.fnUntraced(function* (backup: string) {
  const path = yield* Path.Path;
  return path.join(yield* Variables.dataDirectory.config, "backups", backup);
});

export const migrate = ({ forgotten }: { readonly forgotten: ReadonlyArray<string> }) =>
  Effect.flatMap(
    Versions.upgrade(forgotten),
    Match.valueTags({
      Made: ({ to }) =>
        Console.log(
          `The database was empty, and has the tables of wsctl ${to} now. \`wsctl install\` makes the first administrator, or \`wsctl serve\` says where to do so in a browser.`,
        ),
      Kept: () => Console.log("The tables were up to date already."),
      Changed: ({ backup, from, to }) =>
        Effect.flatMap(placeOf(backup), (place) =>
          Console.log(
            `The tables are up to date for wsctl ${to}. What was there before is in ${place}, and \`wsctl rollback\` goes back to ${from ?? "it"}.`,
          ),
        ),
    }),
  );

export const rollback = (asked: { readonly yes: boolean }) =>
  Effect.gen(function* () {
    const { at, backup, of, to } = yield* Versions.wayBack;
    const { instantWithZone } = yield* format;
    const before = to === null ? "the version before" : `wsctl ${to}`;
    const start = to === of ? "Start it now with the plugins of then." : "Start that version now.";
    const isMeant = yield* Asking.isMeant(
      asked.yes,
      `Go back to ${before}? Whatever was done since ${instantWithZone(at)} is not in its data.`,
    );
    yield* isMeant ? Effect.void : new Ended({ code: codes.refused, says: "Nothing was changed." });
    const replaced = yield* Versions.goBack(backup);
    yield* Console.log(
      `The data is that of ${before} again, as of ${instantWithZone(at)}. ${start}\nWhat was there until now is kept in ${yield* placeOf(replaced)}.`,
    );
  });
