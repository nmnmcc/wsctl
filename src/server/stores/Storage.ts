/**
 * The places where files can lie: the directory of data on the machine
 * itself, buckets of object stores, and servers that take files by SFTP. Each
 * place knows files by their names alone. Which file lies in which place is
 * for `Stores` to know.
 */
import { Context, type DateTime, Effect, Layer, Option, Path, type Stream } from "effect";

import type { Bucket } from "#domain/Stores";

import { Http } from "../modules/Http.ts";
import type { ModuleError } from "../modules/ModuleError.ts";
import * as Variables from "../Variables.ts";
import { bucketOf } from "./Bucket.ts";
import * as Directory from "./Directory.ts";

/** A file as a place lists it. */
export interface Listed {
  readonly name: string;
  /** In bytes. */
  readonly size: number;
  readonly modified: DateTime.Utc;
}

export interface Place {
  /** What the log calls it. */
  readonly title: string;
  /** Finds out whether it takes files, without leaving anything there. */
  readonly look: Effect.Effect<void, ModuleError>;
  /**
   * Writes what a stream brings under a name, in the place of what was there, and answers how many bytes that were. A
   * place where files are seen before they are whole calls this one by the name of the draft until then. If a connection
   * breaks off, that stays there, so whoever writes under ever new names uses one draft for all of them, and writes one
   * after the other.
   */
  readonly write: <E, R>(
    name: string,
    content: Stream.Stream<Uint8Array, E, R>,
    draft?: string,
  ) => Effect.Effect<number, E | ModuleError, R>;
  /** What a file holds. One that is not there is refused. */
  readonly read: (name: string) => Stream.Stream<Uint8Array, ModuleError>;
  /** Removes a file if there is one. */
  readonly remove: (name: string) => Effect.Effect<void, ModuleError>;
  /** Every file there is, in no order. */
  readonly list: Stream.Stream<Listed, ModuleError>;
  /** What the right to do each of these is called there, if it has a name. */
  readonly rights?: Readonly<Record<"list" | "read" | "remove" | "write", string>>;
}

/** Where files lie that do not lie elsewhere. */
export const directory = Effect.gen(function* () {
  const path = yield* Path.Path;
  return path.join(yield* Variables.dataDirectory.config, "attachments");
});

export class Storage extends Context.Service<
  Storage,
  {
    /** The directory `attachments` within `WSCTL_DATA_DIR`, which nobody else on the machine can read. */
    readonly disk: Place;
    /** The directory for copies of everything, if whoever runs wsctl names one in `WSCTL_BACKUP_DIR`. */
    readonly copies: Place | null;
    readonly bucket: (bucket: Bucket) => Place;
  }
>()("wsctl/server/stores/Storage") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { verifying } = yield* Http;
      const copies = yield* Variables.backupDirectory.config;
      return Storage.of({
        disk: yield* Directory.placeOf(yield* directory, { isOwn: true }),
        copies: Option.isSome(copies) ? yield* Directory.placeOf(copies.value, { isOwn: false }) : null,
        bucket: yield* bucketOf(verifying),
      });
    }),
  );
}
