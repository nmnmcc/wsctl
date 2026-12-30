/** Files in a directory of the machine: those that lie nowhere else, and copies on a disk that is mounted for them. */
import { Array, DateTime, Effect, FileSystem, Option, Path, type PlatformError, Schema, Stream } from "effect";

import type { Listed, Place } from "../modules/FileStore.ts";
import { ModuleError, refused } from "../modules/ModuleError.ts";
import * as Shell from "../Shell.ts";

const Coded = Schema.Struct({ code: Schema.String });

/** What the system calls a failure, if it was the system that failed. */
const codeOf = ({ reason }: PlatformError.PlatformError): string =>
  Option.match(Schema.decodeUnknownOption(Coded)(reason.cause), { onNone: () => "", onSome: ({ code }) => code });

type Hindrances = Readonly<Record<string, (directory: string) => string>>;

const closed = (directory: string) => `wsctl cannot write into ${directory}. Give it to the user that runs wsctl.`;

/** What stays so until somebody does something about it. */
const lasting: Hindrances = {
  EACCES: closed,
  EPERM: closed,
  ENOENT: (directory) => `${directory} is not there.`,
  ENOTDIR: (directory) => `${directory} is not a directory.`,
  EROFS: (directory) => `${directory} can only be read.`,
};

/** What may be over in a while. */
const passing: Hindrances = {
  ENOSPC: (directory) => `The disk of ${directory} is full.`,
  EDQUOT: (directory) => `No more may be stored in ${directory}.`,
};

/** Why nothing could be done in a directory, in words that say what to do about it. */
const failureIn =
  (directory: string) =>
  (error: PlatformError.PlatformError): ModuleError => {
    const code = codeOf(error);
    const stays = lasting[code];
    return stays === undefined
      ? new ModuleError({
          reason: "Unreachable",
          detail: passing[code]?.(directory) ?? `${directory}: ${error.message}`,
        })
      : new ModuleError({ reason: "Refused", detail: stays(directory) });
  };

/** The part of a path that is there already. */
const nearest = (to: string): Effect.Effect<string, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const above = path.dirname(to);
    return above === to || (yield* Effect.orElseSucceed(files.exists(to), () => false)) ? to : yield* nearest(above);
  });

/** Fails if nothing could be written into a directory that is there. It only looks. */
const open = Effect.fnUntraced(function* (directory: string) {
  const files = yield* FileSystem.FileSystem;
  yield* files.access(directory, { writable: true }).pipe(Effect.mapError(failureIn(directory)));
  const { type } = yield* Effect.mapError(files.stat(directory), failureIn(directory));
  return type === "Directory" ? undefined : yield* refused(`${directory} is not a directory.`);
});

/**
 * Fails if nothing could be written into a directory that wsctl makes for itself where there is none yet. It only looks:
 * whoever asks may be somebody else than the user that wsctl runs as, and would own what they make.
 */
export const openOwn = Effect.fnUntraced(function* (directory: string) {
  const there = yield* nearest(directory);
  yield* Effect.catchTag(open(there), "ModuleError", (error) =>
    // What is above it may belong to the whole machine, and is nothing to give away.
    there === directory
      ? Effect.fail(error)
      : refused(
          `${directory} is not there, and wsctl cannot make it in ${there}. Make it for the user that runs wsctl, such as with \`install -d -o wsctl -m 0700 ${Shell.quoted(directory)}\`.`,
        ),
  );
});

/** A directory as a place for files. One of its own is made as soon as something is written, and one of others has to be there. */
export const placeOf = Effect.fnUntraced(function* (directory: string, { isOwn }: { readonly isOwn: boolean }) {
  const machine = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const pathOf = (name: string) => path.join(directory, name);
  const failure = failureIn(directory);
  const ready = isOwn ? files.makeDirectory(directory, { recursive: true, mode: 0o700 }) : Effect.void;

  const written = <E, R>(to: string, content: Stream.Stream<Uint8Array, E, R>) =>
    Effect.scoped(
      Effect.gen(function* () {
        const file = yield* Effect.mapError(files.open(to, { flag: "w", mode: 0o600 }), failure);
        yield* Stream.runForEach(content, (bytes) => Effect.mapError(file.writeAll(bytes), failure));
        yield* Effect.mapError(file.sync, failure);
        const { size } = yield* Effect.mapError(file.stat, failure);
        return Number(size);
      }),
    );
  const names = files.readDirectory(directory);

  const place: Place = {
    title: directory,
    look: Effect.provideContext(isOwn ? openOwn(directory) : open(directory), machine),
    write: (name, content, draft) =>
      Effect.gen(function* () {
        yield* Effect.mapError(ready, failure);
        if (draft === undefined) return yield* written(pathOf(name), content);
        const size = yield* Effect.onError(written(pathOf(draft), content), () =>
          Effect.ignore(files.remove(pathOf(draft), { force: true })),
        );
        yield* Effect.mapError(files.rename(pathOf(draft), pathOf(name)), failure);
        return size;
      }),
    read: (name) =>
      files.stream(pathOf(name)).pipe(
        Stream.catchReason(
          "PlatformError",
          "NotFound",
          () => Stream.fromEffect(refused(`${name} is not there.`)),
          (_, error) => Stream.fail(failure(error)),
        ),
      ),
    remove: (name) => Effect.mapError(files.remove(pathOf(name), { force: true }), failure),
    list: (isOwn
      ? Effect.catchReason(names, "PlatformError", "NotFound", () => Effect.succeed(Array.empty<string>()))
      : names
    ).pipe(
      Effect.flatMap(
        Effect.forEach((name) =>
          files.stat(pathOf(name)).pipe(
            Effect.map(({ mtime, size, type }): ReadonlyArray<Listed> =>
              type === "File"
                ? [
                    {
                      name,
                      size: Number(size),
                      modified: Option.match(mtime, {
                        onNone: () => DateTime.makeUnsafe(0),
                        onSome: DateTime.fromDateUnsafe,
                      }),
                    },
                  ]
                : [],
            ),
            // It can be removed while the list is read.
            Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])),
          ),
        ),
      ),
      Effect.map(Array.flatten),
      Effect.mapError(failure),
      Stream.fromEffect,
      Stream.flattenIterable,
    ),
  };
  return place;
});
