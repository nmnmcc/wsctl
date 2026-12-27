/** The languages that the operator has for customers. */
import { Array, Effect } from "effect";

import { Refused } from "#domain/Errors";
import type { Language } from "#domain/Language";
import { languagesOffered } from "#domain/Settings";

import { Actor, asCustomer } from "./Actor.ts";
import { Office } from "./Operation.ts";

/**
 * Refuses a language that customers cannot choose, unless it was theirs before. What staff write down of somebody can be
 * in any.
 */
export const requireOffered = Effect.fnUntraced(function* (language: Language, before: Language | null = null) {
  const actor = yield* Actor;
  const { settings } = yield* Office;
  const isBound = asCustomer(actor) || actor._tag === "Guest";
  const isFine = !isBound || language === before || Array.contains(languagesOffered(settings), language);
  return yield* isFine ? Effect.void : Effect.fail(new Refused({ rule: "language_not_offered" }));
});
