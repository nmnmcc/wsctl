/**
 * What somebody can do on a page of a plugin, or in a section of one of wsctl:
 * a button, with a form if something is to be filled in. wsctl asks who it is
 * where a deed is grave or tells a secret, notes who has done it, and lets
 * nobody do it with anything else than what they are shown.
 *
 * @since 0.1.0
 */
import { Effect, Predicate, Redacted, Schema } from "effect";

import type { Refused } from "#domain/Errors";
import type { Translated } from "#domain/Translated";
import type { Failure } from "#server/database/Database";
import type { ModuleError } from "#server/modules/ModuleError";

import { type DeedAnswer, type DeedKind, opening, type Settings } from "./Kinds.ts";

/**
 * A deed that was not done, for a reason that whoever wanted it reads. What
 * another system said is no such reason, as that is for the staff.
 *
 * @since 0.1.0
 */
export class Declined extends Schema.TaggedError<Declined, { readonly brand: unique symbol }>()("Declined", {
  reason: Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
}) {}

/**
 * Does not do it, and says why to whoever wanted it: in their language, or in
 * every one that the plugin has, as `Plugin.translated` gives them.
 *
 * @since 0.1.0
 */
export const decline = (reason: string | Translated) => Effect.fail(new Declined({ reason }));

/**
 * What a deed answers with: nothing, something secret that is shown once, or
 * the address of a page of wsctl, as a path, or of one on the web, with HTTPS.
 *
 * @since 0.1.0
 */
export type Answer<With extends DeedAnswer | null> = With extends "secret"
  ? Redacted.Redacted
  : With extends "link"
    ? string
    : void;

/**
 * How a deed is written down. What it is told beside the values that were
 * filled in is what its page is told when it is read.
 *
 * @since 0.1.0
 */
export interface Written<Needs, S extends Settings, With extends DeedAnswer | null, Known, R> {
  /** What somebody has to be allowed to do for it, besides to see the page. */
  readonly needs: Needs;
  /** What is filled in for it, of the shapes of `Setting`. `Schema.Struct({})` if it is nothing. */
  readonly asks: S;
  /** Whether it cannot be taken back, so that it is asked about, and whoever does it shows that it is them. */
  readonly isGrave?: boolean;
  /** What it answers with, if it answers anything. */
  readonly answers?: With;
  readonly does: (
    asked: Known & { readonly values: S["Type"] },
  ) => Effect.Effect<Answer<NoInfer<With>>, ModuleError | Declined | Refused | Failure, R>;
}

/**
 * What a deed asks for and what it answers with, from which it follows what
 * words it needs.
 *
 * @since 0.1.0
 */
export interface Asking<S extends Settings, With extends DeedAnswer | null> {
  readonly asks: S;
  readonly answers: NoInfer<With> | null;
}

/** A deed, which tells `known` of whoever does it and of the row to what has been written for it. */
const made = <Needs, S extends Settings, With extends DeedAnswer | null, Told, Known, R>(
  of: string | null,
  { answers, asks, does, isGrave = false, needs }: Written<Needs, S, With, Known, R>,
  known: (viewed: Told, row: string | null) => Effect.Effect<Known>,
): DeedKind<Needs, Told, R> & Asking<S, With> => ({
  needs,
  of,
  asks,
  isGrave,
  answers: answers ?? null,
  does: (viewed, row, filled) =>
    opening(asks, (values) =>
      Effect.map(
        Effect.flatMap(known(viewed, row), (given) => does({ ...given, values })),
        (answer) => ({
          secret: Redacted.isRedacted(answer) ? Redacted.make(globalThis.String(Redacted.value(answer))) : null,
          link: Predicate.isString(answer) ? answer : null,
        }),
      ),
    )(filled),
});

/**
 * Something that is done with the whole of what a page shows. Its button
 * stands beside the title.
 *
 * @since 0.1.0
 */
export const make = <Needs, S extends Settings, Told, R = never, With extends DeedAnswer | null = null>(
  deed: Written<Needs, S, With, Told, R>,
) => made(null, deed, (viewed: Told) => Effect.succeed(viewed));

/**
 * Something that is done with a row of a table of the page. Its button stands
 * in the row, and it is told the `id` of that. wsctl reads the page once more
 * before, and does it only with a row that is there for whoever wants it.
 *
 * @since 0.1.0
 */
export const ofRow = <Needs, S extends Settings, Told, R = never, With extends DeedAnswer | null = null>(
  table: string,
  deed: Written<Needs, S, With, Told & { readonly row: string }, R>,
) =>
  made(table, deed, (viewed: Told, row) =>
    row === null
      ? Effect.die(new TypeError("It is for a row, and was told none."))
      : Effect.succeed({ ...viewed, row }),
  );
