/** The tables of an installation: those of wsctl, those of its plugins, and what they say of what plugins bring. */
import { Array, Effect } from "effect";

import type { Migrations } from "#domain/Health";

import * as Postgres from "./database/Postgres.ts";
import * as Enrolment from "./plugins/Enrolment.ts";
import * as Installed from "./plugins/Installed.ts";
import * as Tables from "./plugins/Tables.ts";

/** Brings all of them up to date, as a part of a transaction. Answers what was named and is forgotten. */
export const run = Effect.fn("Migrations.run")(function* (forgotten: ReadonlyArray<string>) {
  yield* Postgres.migrations;
  const candidates = yield* Installed.all;
  yield* Tables.migrations(candidates, Postgres.migrate);
  return yield* Enrolment.run(candidates, forgotten);
});

/**
 * How many migrations the database has, the names of those that it still lacks and of those of other versions, and what is gone
 * of what plugins have brought.
 */
export const progress = Effect.gen(function* () {
  const own = yield* Postgres.progress;
  const candidates = yield* Installed.all;
  const others = yield* Tables.progress(candidates, Postgres.progressOf);
  // As long as wsctl lacks tables of its own, those that say what plugins bring may be among them.
  const brought = Array.isReadonlyArrayEmpty(own.pending)
    ? yield* Enrolment.progress(candidates)
    : { pending: [], gone: [] };
  return {
    applied: own.applied + others.applied,
    pending: [...own.pending, ...others.pending, ...brought.pending],
    unknown: [...own.unknown, ...others.unknown],
    gone: brought.gone,
  } satisfies Migrations;
}).pipe(Effect.withSpan("Migrations.progress"));
