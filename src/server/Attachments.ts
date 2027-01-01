/**
 * Files that come with messages, and others that staff send. They lie in
 * stores under random names. What people call them is kept in the database
 * only and never becomes a path.
 */
import { Array, ByteSize, Effect, Option, pipe, Stream, String } from "effect";
import { SecureRandom } from "effect/crypto";
import * as Mime from "effect/http/Mime";

import { Refused } from "#domain/Errors";
import { type FilePurpose, isAcceptedType, limitsOf } from "#domain/Files";
import type { Settings } from "#domain/Settings";
import type { FileKind } from "#domain/StoredFile";
import { normalized } from "#domain/Unicode";

import type * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import type { Enclosure } from "./mail/Enclosures.ts";
import { office, operation } from "./Operation.ts";
import { withoutTraces } from "./PictureData.ts";
import * as Scans from "./stores/Scans.ts";
import * as Stores from "./stores/Stores.ts";

/** A file that someone sends. */
export interface Upload<E = never, R = never> {
  readonly name: string;
  readonly content: Stream.Stream<Uint8Array, E, R>;
}

/** A file that lies in a store, as the database refers to it. */
export type StoredFile = Pick<
  typeof tables.attachments.$inferSelect,
  "name" | "scan" | "size" | "storedAs" | "storeId"
>;

const longestName = 200;

/**
 * What people get to see as the name of a file: the last part of a path on
 * any system, without characters that would make it look like another name.
 */
export const cleanName = (name: string): string =>
  pipe(
    name,
    String.replace(/^.*[/\\]/su, ""),
    String.replaceAll(/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu, ""),
    normalized("NFC"),
    String.takeRight(longestName),
    String.toWellFormed,
    String.trim,
  );

/** Whether the operator accepts files with messages of the type that a name shows. */
export const isAccepted = (name: string, settings: Settings): boolean =>
  isAcceptedType(cleanName(name), limitsOf(settings).messages.types);

/** The size of the largest file that the operator accepts with a message. */
export const largest = (settings: Settings) => ByteSize.mebibytes(limitsOf(settings).messages.megabytes);

const refusal = (name: string) => new Refused({ rule: "attachment_refused", detail: name });

/**
 * Whether pictures lose what tells where and with what they were taken. What staff put up for download, or keep with an
 * account, stays as it is to the last bit, and so does what suppliers send.
 */
const losesTraces: Readonly<Record<FilePurpose, boolean>> = {
  messages: true,
  pictures: true,
  downloads: false,
  suppliers: false,
};

/** Removes files again that nothing came of. What cannot be removed now is removed by the sweep. */
export const discarded = (files: ReadonlyArray<Stores.Kept>) =>
  Effect.forEach(files, ({ storeId, storedAs }) => Effect.ignore(Stores.discard({ storeId, storedAs })), {
    discard: true,
  });

/**
 * Puts files where their kind goes and records them in an operation. What they are for limits them, wherever they stay.
 * They are removed unless all of it succeeds, also that staff are told of what was found in them. Once they are written,
 * nothing but the operation itself decides about that, not even a visitor who leaves.
 */
export const withFiles = Effect.fn("Attachments.withFiles")(function* <E, R, A, E2, R2>(
  uploads: ReadonlyArray<Upload<E, R>>,
  record: (files: ReadonlyArray<StoredFile>) => Effect.Effect<A, E2, R2>,
  kind: Exclude<FileKind, "look">,
  purpose: FilePurpose,
) {
  const { settings } = yield* office;
  const { megabytes, most, types } = limitsOf(settings)[purpose];
  if (uploads.length > most) return yield* refuse("attachments_too_many");
  const random = yield* SecureRandom.SecureRandom;
  const storeId = yield* Stores.homeOf(kind);
  const named = yield* Effect.forEach(uploads, ({ content, name }) =>
    Effect.map(random.uuidV4(), (storedAs) => ({ content, name: cleanName(name), storedAs, storeId })),
  );
  const store = Effect.forEach(named, ({ content, name, storedAs }) => {
    if (!isAcceptedType(name, types)) return Effect.fail(refusal(name));
    const limited = Stream.limitBytes<E | Refused, R>(content, ByteSize.mebibytes(megabytes), () =>
      Stream.fail(refusal(name)),
    );
    return Effect.map(
      Stores.write({ storedAs, storeId }, losesTraces[purpose] ? withoutTraces(limited) : limited),
      (size) => ({ name, size, storedAs, storeId }),
    );
  }).pipe(
    // All at once, so that nobody waits for one after the other.
    Effect.flatMap(
      Effect.forEach((file) => Effect.map(Scans.first(file), (scan): StoredFile => ({ ...file, scan })), {
        concurrency: "unbounded",
      }),
    ),
  );
  return yield* Effect.uninterruptibleMask((restore) =>
    restore(store).pipe(
      Effect.flatMap((files) => operation(Effect.tap(record(files), () => Scans.tell(files)))),
      Effect.onError(() => discarded(named)),
    ),
  );
});

/** Types that a program can be told without harm. Anything else is merely bytes. */
const harmless = [
  "application/gzip",
  "application/pdf",
  "application/zip",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
];

const mediaTypeOf = (name: string): string =>
  Mime.getType(name).pipe(
    Option.filter((type) => Array.contains(harmless, type)),
    Option.getOrElse(() => "application/octet-stream"),
  );

/** Has a browser save a file under its name, whatever it is, rather than show it (RFC 8187). */
export const dispositionOf = (name: string): string =>
  pipe(
    encodeURIComponent(name),
    String.replaceAll("'", "%27"),
    String.replaceAll("(", "%28"),
    String.replaceAll(")", "%29"),
    String.replaceAll("*", "%2A"),
    (escaped) => `attachment; filename*=UTF-8''${escaped}`,
  );

/** Refuses a file that nobody can load yet, or at all. */
export const requireOpen = ({ name, scan }: Pick<StoredFile, "name" | "scan">) =>
  scan._tag === "Passed"
    ? Effect.void
    : Effect.fail(new Refused({ rule: scan._tag === "Waiting" ? "file_waiting" : "file_held", detail: name }));

/** A file to be sent to someone who may have it. */
export const sending = Effect.fnUntraced(function* (file: StoredFile) {
  yield* requireOpen(file);
  return {
    name: file.name,
    size: file.size,
    mediaType: mediaTypeOf(file.name),
    disposition: dispositionOf(file.name),
    content: yield* Stores.opened(file),
  };
});

/** A file that goes along with a mail, unless nobody can load it. */
export const enclosed = Effect.fn("Attachments.enclosed")(function* (file: StoredFile) {
  if (file.scan._tag !== "Passed") return Option.none();
  const parts = yield* Stream.runCollect(Stores.contentOf(file));
  return Option.some<Enclosure>({ name: file.name, type: mediaTypeOf(file.name), content: Buffer.concat(parts) });
});
