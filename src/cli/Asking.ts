/** What a command needs to know: it is said with the command, or asked for one by one, and refused in words for people. */
import { Array, DateTime, Effect, Match, Option, Predicate, type Redacted, Schema, String, Terminal } from "effect";
import { Flag, Prompt, TerminalCapabilities } from "effect/cli";

import * as Problem from "#domain/Problem";
import { common } from "#localization/catalogs/en/common";
import * as Format from "#localization/Format";
import { isSame } from "#server/security/Sameness";

import { codes, Ended } from "./Ending.ts";

const onPages = common.problem(
  Format.make({ language: "en", region: null, timeZone: DateTime.zoneMakeNamedUnsafe("UTC") }),
);
/** On a page these are selected, and here somebody types them. */
const typed: Readonly<Record<string, string>> = {
  zone: "Not the name of a time zone, such as Asia/Tokyo",
  currency: "Not a currency of ISO 4217, such as EUR or JPY",
};
const words: typeof onPages = {
  ...onPages,
  Misshapen: (problem) => typed[problem.shape] ?? onPages.Misshapen(problem),
};

/** What is wrong with something, as a page would say it. */
const wrongWith = ({ issue }: Schema.SchemaError): string => {
  const [problem] = Problem.ofIssue(issue).values();
  return problem === undefined ? "Not possible" : Match.valueTags(problem, words);
};

/** Makes sure that somebody can be asked for what is missing, as from a script, where nobody would hear a question. */
export const canAsk = Effect.fnUntraced(function* (missing: ReadonlyArray<string>) {
  const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
  if (canPrompt || Array.isReadonlyArrayEmpty(missing)) return undefined;
  return yield* new Ended({
    code: codes.usage,
    says: `There is no terminal to ask on. Give ${Array.join(missing, ", ")} with the command.`,
  });
});

/** Asks for something that could have been given by a name. Whoever leaves at a question has left the command. */
const ask = <A>(name: string, question: Prompt.Prompt<A>) =>
  Effect.andThen(
    canAsk([name]),
    Effect.catchTag(Prompt.run(question), "QuitError", () => Effect.fail(new Ended({ code: codes.left }))),
  );

/** Whether somebody means it, unless they have said so already. */
export const isMeant = (given: boolean, message: string) =>
  given ? Effect.succeed(true) : ask("--yes", Prompt.Confirm({ message }));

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
    /** What an answer without a word means. */
    readonly usual?: string;
    /** How it is read, whichever way somebody writes it. */
    readonly tidied?: (text: string) => string;
  },
) {
  const read = (text: string) =>
    String.trim(text) === ""
      ? Effect.fail(words.Missing({ _tag: "Missing" }))
      : Effect.mapError(Schema.decodeEffect(schema)(tidied(text)), wrongWith);
  // It stands beside the question and not in the answer, where whoever types their own would have to delete it first.
  const orUsual = (text: string) => (String.trim(text) === "" ? (usual ?? text) : text);
  const question = Prompt.String({
    message: usual === undefined ? message : `${message} (${usual})`,
    validate: (text) => Effect.as(read(orUsual(text)), orUsual(text)),
  });
  const text = Option.isSome(given) ? given.value : yield* ask(`--${name}`, question);
  return yield* Effect.mapError(read(text), (says) => new Ended({ code: codes.usage, says: `--${name}: ${says}` }));
});

/**
 * A secret, which is never a flag, as everyone on the machine could read it in the list of programs. Nobody sees what they
 * type, so they type it twice, and every try begins with an empty field: what is left in one gets into the next unseen.
 */
export const secret = Effect.fn("Asking.secret")(function* <A>(
  given: Option.Option<Redacted.Redacted>,
  schema: Schema.Codec<A, Redacted.Redacted>,
  { message, variable }: { readonly message: string; readonly variable: string },
) {
  const read = (text: Redacted.Redacted) => Effect.mapError(Schema.decodeEffect(schema)(text), wrongWith);
  if (Option.isSome(given)) {
    return yield* Effect.mapError(
      read(given.value),
      (says) => new Ended({ code: codes.configuration, says: `${variable}: ${says}` }),
    );
  }
  const { display } = yield* Terminal.Terminal;
  return yield* Effect.gen(function* () {
    const first = yield* ask(variable, Prompt.Password({ message }));
    const wanted = yield* read(first);
    const second = yield* ask(variable, Prompt.Password({ message: `${message}, once more` }));
    return isSame(first, second) ? wanted : yield* Effect.fail("Not the same. Type both again");
  }).pipe(
    Effect.tapError((wrong) => (Predicate.isString(wrong) ? Effect.orDie(display(`${wrong}\n`)) : Effect.void)),
    Effect.retry({ while: Predicate.isString }),
  );
});

/** One of a few. */
export const choice = <A extends string>(
  given: Option.Option<A>,
  { message, name }: { readonly name: string; readonly message: string },
  choices: ReadonlyArray<{ readonly title: string; readonly value: A }>,
) => (Option.isSome(given) ? Effect.succeed(given.value) : ask(`--${name}`, Prompt.Select({ message, choices })));
