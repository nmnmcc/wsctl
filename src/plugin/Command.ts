/**
 * Commands that a plugin adds to the program, for whoever runs wsctl:
 * `wsctl plugins run our-bank collect --with days=30`. What one is told is
 * checked as a form is, and what it answers is printed.
 *
 * @since 0.1.0
 */
import { Effect } from "effect";

import type { Refused } from "#domain/Errors";
import type { Failure } from "#server/database/Database";
import type { ModuleError } from "#server/modules/ModuleError";

import { type CommandKind, type ConnectorKind, opening, type Settings } from "./Kinds.ts";
import type { Uses } from "./Page.ts";

/**
 * Makes a command. `asks` is what it is told, of the shapes of `Setting`, but
 * nothing secret, as a command line is seen by others and kept. `does` answers
 * with the lines that are printed.
 *
 * @since 0.1.0
 */
export const make = <S extends Settings, By extends ConnectorKind | null = null>({
  asks,
  by,
  does,
}: {
  readonly asks: S;
  /** The connector of the plugin through which it speaks to another system. Without that in use it does not run. */
  readonly by?: By;
  readonly does: (
    values: S["Type"],
  ) => Effect.Effect<ReadonlyArray<string>, ModuleError | Refused | Failure, Uses<NoInfer<By>>>;
}): CommandKind & { readonly asks: S } => ({
  asks,
  by: by ?? null,
  does: opening(asks, (values) => Effect.suspend(() => does(values))),
});
