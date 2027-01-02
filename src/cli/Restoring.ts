/** The command `restore`: it brings back everything from a backup. */
import { Array, Console, Effect, FileSystem, Option, Redacted, Result, Stdio, Stream, String } from "effect";

import { refused } from "#server/modules/ModuleError";
import * as Requirements from "#server/Requirements";
import * as Restoring from "#server/Restoring";

import { format } from "./Answering.ts";
import { codes, Ended } from "./Ending.ts";

/** The private keys in a file as `age-keygen` writes it. What begins with `#` there is for people. */
const keysIn = Effect.fnUntraced(function* (file: string) {
  const files = yield* FileSystem.FileSystem;
  const keys = Array.filterMap(String.split(yield* files.readFileString(file), /\r?\n/u), (line) => {
    const key = String.trim(line);
    return key === "" || String.startsWith("#")(key) ? Result.failVoid : Result.succeed(Redacted.make(key));
  });
  return Array.isReadonlyArrayNonEmpty(keys)
    ? keys
    : yield* new Ended({ code: codes.refused, says: `There is no private key in ${file}.` });
});

export const restore = (asked: { readonly backup: string; readonly key: Option.Option<string> }) =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const { stdin } = yield* Stdio.Stdio;
    const identities = Option.isSome(asked.key) ? yield* keysIn(asked.key.value) : [];
    const content = Stream.catchTag(
      asked.backup === "-" ? stdin : files.stream(asked.backup),
      "PlatformError",
      ({ message }) => Stream.fromEffect(refused(message)),
    );
    const { files: brought, madeAt, taken } = yield* Restoring.restore(content, identities);
    const { instantWithZone, number } = yield* format;
    const lacks = Array.filter(yield* Requirements.checks, ({ ok }) => !ok);
    yield* Console.log(
      Array.join(
        [
          `Everything is as it was at ${instantWithZone(madeAt)}. Files: ${number(brought)}.`,
          ...(taken === 0
            ? []
            : [`So many of them were not in their file store, and lie on this machine now: ${number(taken)}.`]),
          ...Array.map(lacks, ({ says }) => `✗ ${says}`),
          "wsctl sends no emails and does nothing by itself until somebody lets it, on Operations → Status → Health. See to what has happened since the backup before that: documents, payments, and what was set up.",
        ],
        "\n",
      ),
    );
  });
