/** Why the server did not do or show something, in words. */
import { Array, Match, Schema, SchemaTransformation } from "effect";
import { HttpApiClientError, HttpApiError } from "effect/http-api";

import { TooLarge, Unavailable, WrongMediaType } from "#domain/api/Protocol";
import { Denial, type Rule } from "#domain/Errors";
import { denialText } from "#localization/Refusals";

import { isOutdated } from "./Outdated.ts";
import type { Wording } from "./Words.ts";

/** What the form of a payment provider does not take, in its own words. It may have none. */
export class FormRefused extends Schema.TaggedError<FormRefused, { readonly brand: unique symbol }>()("FormRefused", {
  message: Schema.String,
}) {}

/** A problem says what it is by its status alone, which no reader insists on. So its name is written down with it. */
const named = <const Tag extends string, T, E>(tag: Tag, problem: Schema.Codec<T, E>) =>
  Schema.TaggedStruct(tag, { problem }).pipe(
    Schema.decodeTo(
      Schema.toType(problem),
      SchemaTransformation.transform({
        decode: ({ problem: one }) => one,
        encode: (one) => ({ _tag: tag, problem: one }),
      }),
    ),
  );

export const Failure = Schema.Union([
  FormRefused,
  ...Denial.members,
  named("BadRequestProblem", HttpApiError.BadRequestProblem),
  named("TooLarge", TooLarge),
  named("WrongMediaType", WrongMediaType),
  named("InternalServerErrorProblem", HttpApiError.InternalServerErrorProblem),
  named("Unavailable", Unavailable),
  HttpApiClientError.HttpApiClientError,
]);
export type Failure = typeof Failure.Type;

/** Whether the server has understood it and does not want it. */
export const isDenial = Schema.is(Denial);

/** Whether it was one of these rules. */
export const isRefusal = (failure: Failure, ...rules: ReadonlyArray<Rule>): boolean =>
  failure._tag === "Refused" && Array.contains(rules, failure.rule);

export const explain = (failure: Failure, words: Wording): string => {
  if (isDenial(failure)) return denialText(failure, words);
  const { common, denial } = words.messages;
  const { failure: texts } = common;
  // Each version of wsctl understands its own pages. The next one may ask for more, and answer something else.
  const misunderstood = isOutdated() ? texts.outdated : null;
  return Match.valueTags(failure, {
    BadRequestProblem: () => misunderstood ?? texts.invalid,
    TooLarge: () => texts.tooLarge,
    WrongMediaType: () => texts.broken,
    InternalServerErrorProblem: ({ instance }) => (instance === undefined ? texts.broken : denial.broken(instance)),
    Unavailable: () => denial.unavailable,
    FormRefused: ({ message }) => message || common.providerUnavailable,
    HttpApiClientError: ({ kind }) => (kind === "TransportError" ? texts.unreachable : (misunderstood ?? texts.broken)),
  });
};
