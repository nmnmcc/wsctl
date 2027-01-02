/** The languages that the operator has for customers. */
import { Array, Effect } from "effect";

import { Refused } from "#domain/Errors";
import type { Language } from "#domain/Language";
import { languagesOffered } from "#domain/Settings";

import { Actor, asCustomer } from "./Actor.ts";
import { Office } from "./Operation.ts";
import { languagesHere, readableByStaff } from "./Wording.ts";

/** What somebody had before stays as it is, whatever is offered now. */
const requireAmong = (offered: ReadonlyArray<Language>, language: Language, before: Language | null) =>
  language === before || Array.contains(offered, language)
    ? Effect.void
    : Effect.fail(new Refused({ rule: "language_not_offered" }));

/**
 * Refuses a language that somebody cannot be written to in, unless it was theirs before: for customers and strangers each
 * that the operator does not offer, and for staff each of which the words are not here.
 */
export const requireOffered = Effect.fnUntraced(function* (language: Language, before: Language | null = null) {
  const actor = yield* Actor;
  const { settings } = yield* Office;
  const isBound = asCustomer(actor) || actor._tag === "Guest";
  yield* requireAmong(isBound ? languagesOffered(settings) : yield* languagesHere, language, before);
});

/** Refuses a language in which there is no wsctl for staff, unless it was theirs before. */
export const requireForStaff = Effect.fnUntraced(function* (language: Language, before: Language | null = null) {
  const { settings } = yield* Office;
  const { offered } = yield* readableByStaff(settings);
  yield* requireAmong(offered, language, before);
});
