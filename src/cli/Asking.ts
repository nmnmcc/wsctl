/** What a command needs to know: it is said with the command, or asked for one by one, and refused in words for people. */
import { DateTime, Effect, Match, Option, Redacted, Schema, String } from "effect";
import { Flag, Prompt } from "effect/cli";

import * as Problem from "#domain/Problem";
import { common } from "#localization/catalogs/en/common";
import * as Format from "#localization/Format";

import { codes, Ended } from "./Ending.ts";

const onPages = common.problem(
  Format.make({ language: "en", region: null, timeZone: DateTime.zoneMakeNamedUnsafe("UTC") }),
);
/** On a page a time zone is selected, and here somebody types it. */
const words: typeof onPages = {
  ...onPages,
  Misshapen: (problem) =>
    problem.shape === "zone" ? "Not the name of a time zone, such as Asia/Tokyo" : onPages.Misshapen(problem),
};

/** What is wrong with something, as a page would say it. */
const wrongWith = ({ issue }: Schema.SchemaError): string => {
  const [problem] = Problem.ofIssue(issue).values();
  return problem === undefined ? "Not possible" : Match.valueTags(problem, words);
};

/** Asks. Whoever leaves at a question has left the command. */
const ask = <A>(question: Prompt.Prompt<A>) =>
  Effect.catchTag(Prompt.run(question), "QuitError", () => Effect.fail(new Ended({ code: codes.left })));

/** Something that can be said with the command. */
export const flag = (name: string, description: string) =>
  Flag.String(name).pipe(Flag.withDescription(description), Flag.optional);

/** What was said for a flag, or else the answer to a question, which is asked again until it is one. */
export const answer = Effect.fn("Asking.answer")(function* <A>(
  given: Option.Option<string>,
  schema: Schema.Codec<A, string>,
  {
    message,
    name,
    tidied = String.trim,
    usual,
  }: {
    readonly name: string;
    readonly message: string;
    readonly usual?: string;
    /** How it is read, whichever way somebody writes it. */
    readonly tidied?: (text: string) => string;
  },
) {
  const read = (text: string) =>
    String.trim(text) === ""
      ? Effect.fail(words.Missing({ _tag: "Missing" }))
      : Effect.mapError(Schema.decodeEffect(schema)(tidied(text)), wrongWith);
  const question = Prompt.String({
    message,
    ...(usual === undefined ? {} : { default: usual }),
    validate: (text) => Effect.as(read(text), text),
  });
  const text = Option.isSome(given) ? given.value : yield* ask(question);
  return yield* Effect.mapError(read(text), (says) => new Ended({ code: codes.usage, says: `--${name}: ${says}` }));
});

/** A secret, which is never a flag, as everyone on the machine could read it in the list of programs. */
export const secret = Effect.fn("Asking.secret")(function* <A>(
  given: Option.Option<Redacted.Redacted>,
  schema: Schema.Codec<A, Redacted.Redacted>,
  { message, variable }: { readonly message: string; readonly variable: string },
) {
  const read = (text: Redacted.Redacted) => Effect.mapError(Schema.decodeEffect(schema)(text), wrongWith);
  const question = Prompt.Password({ message, validate: (text) => Effect.as(read(Redacted.make(text)), text) });
  const text = Option.isSome(given) ? given.value : yield* ask(question);
  return yield* Effect.mapError(
    read(text),
    (says) => new Ended({ code: codes.configuration, says: `${variable}: ${says}` }),
  );
});

/** One of a few. */
export const choice = <A extends string>(
  given: Option.Option<A>,
  message: string,
  choices: ReadonlyArray<{ readonly title: string; readonly value: A }>,
) => (Option.isSome(given) ? Effect.succeed(given.value) : ask(Prompt.Select({ message, choices })));
