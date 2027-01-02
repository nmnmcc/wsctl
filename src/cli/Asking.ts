/** What a command needs to know: it is said with the command, or asked for one by one, and refused in words for people. */
import { Array, DateTime, Effect, Match, Option, Predicate, type Redacted, Schema, String, Terminal } from "effect";
import { Prompt, TerminalCapabilities } from "effect/cli";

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

const nobodyThere = (missing: ReadonlyArray<string>) =>
  `There is no terminal to ask on. Give ${Array.join(missing, ", ")} with the command.`;

/** Makes sure that somebody can be asked, as from a script nobody would hear the question. */
const canAsk = Effect.fnUntraced(function* (name: string) {
  const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
  yield* canPrompt ? Effect.void : Effect.fail(new Ended({ code: codes.usage, says: nobodyThere([name]) }));
});

/** What is known of an answer before anybody is asked for it. */
interface Known {
  readonly name: string;
  readonly isMissing: boolean;
  /** What is wrong with what was said, if anything was. */
  readonly wrong: string | null;
}

/** Judges what was said with the command. */
const judged = <A, B, R>(
  name: string,
  given: Option.Option<A>,
  read: (said: A) => Effect.Effect<B, string, R>,
): Effect.Effect<Known, never, R> =>
  Option.match(given, {
    onNone: () => Effect.succeed({ name, isMissing: true, wrong: null }),
    onSome: (said) =>
      Effect.match(read(said), {
        onFailure: (wrong) => ({ name, isMissing: false, wrong }),
        onSuccess: () => ({ name, isMissing: false, wrong: null }),
      }),
  });

/** Says all at once that is wrong with what was said, and all that is missing where nobody can be asked for it. */
export const requireAll = Effect.fnUntraced(function* (all: ReadonlyArray<Known>) {
  const { canPrompt } = yield* TerminalCapabilities.TerminalCapabilities;
  const wrong = Array.filter(all, (one) => one.wrong !== null);
  const missing = canPrompt ? [] : Array.filter(all, ({ isMissing }) => isMissing);
  const unfit = [...wrong, ...missing];
  const ended = new Ended({
    // What is no flag is configured.
    code: Array.some(unfit, ({ name }) => String.startsWith("--")(name)) ? codes.usage : codes.configuration,
    says: Array.join(
      [
        ...Array.map(wrong, (one) => `${one.name}: ${one.wrong}`),
        ...(Array.isReadonlyArrayEmpty(missing) ? [] : [nobodyThere(Array.map(missing, ({ name }) => name))]),
      ],
      "\n",
    ),
  });
  yield* Array.isReadonlyArrayEmpty(unfit) ? Effect.void : Effect.fail(ended);
});

/** Asks for something that could have been given by a name. Whoever leaves at a question has left the command. */
const ask = <A>(name: string, question: Prompt.Prompt<A>) =>
  Effect.andThen(
    canAsk(name),
    Effect.catchTag(Prompt.run(question), "QuitError", () => Effect.fail(new Ended({ code: codes.left }))),
  );

/** Whether somebody means it, unless they have said so already. */
export const isMeant = (given: boolean, message: string) =>
  given ? Effect.succeed(true) : ask("--yes", Prompt.Confirm({ message }));

/** What can be said for a flag, or else is asked for. */
interface Question<A> {
  readonly name: string;
  readonly message: string;
  readonly schema: Schema.Codec<A, string>;
  /** What an answer without a word means. */
  readonly usual?: string;
  /** How it is read, whichever way somebody writes it. */
  readonly tidied?: (text: string) => string;
}

const readAs =
  <A>({ schema, tidied = String.trim }: Pick<Question<A>, "schema" | "tidied">) =>
  (text: string) =>
    String.trim(text) === ""
      ? Effect.fail(words.Missing({ _tag: "Missing" }))
      : Effect.mapError(Schema.decodeEffect(schema)(tidied(text)), wrongWith);

/** What is known of an answer to a question by its flag. */
export const said = <A>(given: Option.Option<string>, question: Question<A>) =>
  judged(`--${question.name}`, given, readAs(question));

/** What was said for a flag, or else the answer to a question, which is asked again until it is one. */
export const answer = Effect.fn("Asking.answer")(function* <A>(given: Option.Option<string>, asked: Question<A>) {
  const { message, name, usual } = asked;
  const read = readAs(asked);
  // It stands beside the question and not in the answer, where whoever types their own would have to delete it first.
  const orUsual = (text: string) => (String.trim(text) === "" ? (usual ?? text) : text);
  const question = Prompt.String({
    message: usual === undefined ? message : `${message} (${usual})`,
    validate: (text) => Effect.as(read(orUsual(text)), orUsual(text)),
  });
  const text = Option.isSome(given) ? given.value : yield* ask(`--${name}`, question);
  return yield* Effect.mapError(read(text), (says) => new Ended({ code: codes.usage, says: `--${name}: ${says}` }));
});

interface SecretQuestion<A> {
  readonly variable: string;
  readonly message: string;
  readonly schema: Schema.Codec<A, Redacted.Redacted>;
}

const readSecretAs =
  <A>({ schema }: Pick<SecretQuestion<A>, "schema">) =>
  (text: Redacted.Redacted) =>
    Effect.mapError(Schema.decodeEffect(schema)(text), wrongWith);

/** What is known of a secret by its variable. */
export const configured = <A>(given: Option.Option<Redacted.Redacted>, question: SecretQuestion<A>) =>
  judged(question.variable, given, readSecretAs(question));

/**
 * A secret, which is never a flag, as everyone on the machine could read it in the list of programs. Nobody sees what they
 * type, so they type it twice, and every try begins with an empty field: what is left in one gets into the next unseen.
 */
export const secret = Effect.fn("Asking.secret")(function* <A>(
  given: Option.Option<Redacted.Redacted>,
  asked: SecretQuestion<A>,
) {
  const { message, variable } = asked;
  const read = readSecretAs(asked);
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

/** What is known of one of a few, which the command has judged already. */
export const chosen = <A extends string>(given: Option.Option<A>, name: string) =>
  judged(`--${name}`, given, Effect.succeed);

/** One of a few. */
export const choice = <A extends string>(
  given: Option.Option<A>,
  { message, name }: { readonly name: string; readonly message: string },
  choices: ReadonlyArray<{ readonly title: string; readonly value: A }>,
) => (Option.isSome(given) ? Effect.succeed(given.value) : ask(`--${name}`, Prompt.Select({ message, choices })));
