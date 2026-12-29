import { PgliteClient } from "@effect/sql-pglite";
/** PostgreSQL within the process, as the demo and the tests of plugins have it. */
import { type ParserOptions, PGlite, type PGliteOptions, type QueryOptions } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import * as Drizzle from "drizzle-orm/effect-pglite";
import { Array, Effect, Function, Predicate } from "effect";

import type { extensions as needed } from "./Database.ts";
import { relations } from "./relations.ts";

/** The parts of PostgreSQL that the migrations ask for. */
const extensions = { btree_gist, pg_trgm } satisfies Record<(typeof needed)[number], unknown>;

/** The numbers by which PostgreSQL knows some types, and the one that leaves a type for it to find. */
const types = { day: 1082, moment: 1184, whole: 20, unsaid: 0 };

/**
 * Days and large numbers as the driver of the server reads them. By itself PGlite makes a moment of a day, which is
 * only a day again where drizzle knows the column that it comes from.
 */
const parsers: ParserOptions = { [types.day]: Function.identity, [types.whole]: BigInt };

/** Writes and runs the queries. A day has nothing to be made of it, as it comes as the text that it is. */
export const drizzle = Drizzle.makeWithDefaults({
  relations,
  codecs: { ...Drizzle.effectPgliteCodecs, "date:string": {} },
});

/**
 * Says of every moment that it is one, as the driver of the server does. Left to
 * guess, PostgreSQL takes a moment that a span of time is taken from for a span
 * of time itself.
 */
class Telling extends PGlite {
  override query<T>(query: string, params: Array<unknown> = [], options?: QueryOptions) {
    const paramTypes = Array.map(params, (param) => (Predicate.isDate(param) ? types.moment : types.unsaid));
    return super.query<T>(query, params, { ...options, paramTypes });
  }
}

/** A database that lives as long as the layer. */
export const layer = (options: Omit<PGliteOptions, "extensions"> = {}) =>
  PgliteClient.layerFrom(
    Effect.acquireRelease(
      Effect.sync(() => new Telling({ ...options, extensions, parsers })),
      (pglite) => Effect.promise(() => pglite.close()).pipe(Effect.timeoutOption("1 second")),
    ).pipe(
      Effect.tap((pglite) => Effect.promise(() => pglite.waitReady)),
      Effect.flatMap((liveClient) => PgliteClient.fromClient({ liveClient })),
    ),
  );
