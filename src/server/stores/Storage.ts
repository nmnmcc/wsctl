/** The places on the machine itself where files can lie. Those elsewhere are in the stores that `Stores` opens, and in `Sftp`. */
import { Context, Effect, Layer, Option, Path, Stream } from "effect";

import type { Place } from "../modules/FileStore.ts";
import type { ModuleError } from "../modules/ModuleError.ts";
import * as Variables from "../Variables.ts";
import * as Directory from "./Directory.ts";

/** A place that nothing reaches, and why. */
export const closed = (title: string, why: Effect.Effect<never, ModuleError>): Place => ({
  title,
  look: why,
  write: () => why,
  read: () => Stream.fromEffect(why),
  remove: () => why,
  list: Stream.fromEffect(why),
});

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
  }
>()("wsctl/server/stores/Storage") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const copies = yield* Variables.backupDirectory.config;
      return Storage.of({
        disk: yield* Directory.placeOf(yield* directory, { isOwn: true }),
        copies: Option.isSome(copies) ? yield* Directory.placeOf(copies.value, { isOwn: false }) : null,
      });
    }),
  );
}
