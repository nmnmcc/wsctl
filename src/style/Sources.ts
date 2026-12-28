/**
 * From what the pages are built. A build notes it beside its files, so that whoever serves them can tell whether they are
 * those of the source that runs: the server and the browser draw the same page, and with others nothing on it reacts.
 */
import { Array, Effect, FileSystem, Path, Schema } from "effect";
import { Digest } from "effect/crypto";

/** The paths of files below the directory of wsctl, and the digest of what they hold together. */
export const Sources = Schema.fromJsonString(
  Schema.Struct({ files: Schema.Array(Schema.String), digest: Schema.String }),
);

/** Where a build has it. */
export const sourcesFile = ".vite/sources.json";

/** The digest of files as they are now. One that is gone is none that a build was made from. */
export const digestOf = Effect.fnUntraced(function* (root: string, files: ReadonlyArray<string>) {
  const system = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Digest.Digest;
  const each = yield* Effect.forEach(
    files,
    (file) =>
      system.readFile(path.join(root, file)).pipe(
        Effect.flatMap((bytes) => digest.digestHex(Digest.sha256, bytes)),
        Effect.orElseSucceed(() => "gone"),
        Effect.map((held) => `${file} ${held}\n`),
      ),
    { concurrency: 32 },
  );
  return yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(Array.join(each, "")));
});
