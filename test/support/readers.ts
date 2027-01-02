/** Reads another system that a test plays, as `wsctl import from` does. */
import { Array, Effect, Layer, type Schema, String } from "effect";

import { services } from "#plugin/Testing";
import { filesOf } from "#server/imports/Taken";
import type { Http } from "#server/modules/Http";
import { bundled } from "#server/plugins/Bundled";
import * as Loader from "#server/plugins/Loader";

export const readFrom = Effect.fnUntraced(function* (system: string, settings: Schema.Json, http: Layer.Layer<Http>) {
  const readers = yield* Loader.readers(bundled);
  const { read } = yield* Effect.orDie(Effect.fromOption(Array.findFirst(readers, ({ name }) => name === system)));
  return yield* read(settings).pipe(Effect.flatMap(filesOf), Effect.provide(yield* Layer.build(services(http))));
});

/** What a file has, line by line. */
export const linesOf = (file: Uint8Array | undefined) =>
  String.split(String.trim(new TextDecoder().decode(file)), /\r?\n/);
