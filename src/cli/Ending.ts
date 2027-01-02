/**
 * How a command ends that could not do its work: with a plain line that says what to do, and with a code for programs.
 * What stands behind a mistake of wsctl itself is only shown to whoever asks for it.
 */
import {
  Array,
  Cause,
  Console,
  Data,
  Effect,
  Exit,
  Fiber,
  Layer,
  Logger,
  Option,
  pipe,
  Predicate,
  Runtime,
  Schema,
  Scope,
  String,
  Struct,
} from "effect";
import { CliError, CliOutput, TerminalCapabilities } from "effect/cli";

import type { Check } from "#domain/Health";

/** Those above 60 are of `sysexits.h`, so that systemd and mail servers know them as well. */
export const codes = {
  /** Everything runs, but there is something to look at, such as a task of the daily work that has failed. */
  attention: 1,
  /** The command was typed wrong. */
  usage: 64,
  /** What was asked for is not possible. */
  refused: 65,
  /** The database does not answer, or something else listens where wsctl should. */
  unavailable: 69,
  /** Something went wrong in wsctl itself. */
  mistake: 70,
  /** Something is missing or set up wrong, and stays so until somebody changes it. */
  configuration: 78,
  /** Whoever runs the command has left at a question, as with Ctrl+C anywhere else. */
  left: 130,
} as const;

/** Ends a command with a code, and with what there is to say, unless that was said already. */
export class Ended extends Data.TaggedError("Ended")<{ readonly code: number; readonly says?: string }> {
  override readonly [Runtime.errorExitCode] = this.code;
  override readonly [Runtime.errorReported] = false;
}

/** The code for what is missing. A database may be back in a moment, so whoever waits for it can try again. */
export const codeOf = (lacks: ReadonlyArray<Check>): number =>
  Array.every(lacks, ({ name }) => name === "DatabaseSilent") ? codes.unavailable : codes.configuration;

/** Whether `Command.run` has said it: how a command is written, or an error that has words of its own for people. */
const isSaid = (error: unknown): boolean =>
  CliError.isCliError(error) || (Predicate.isObject(error) && CliError.getUserMessage(error) !== undefined);

/** What can go wrong is known all over the server, which is only loaded for that once something has. */
const meaningOf = (error: unknown): Effect.Effect<Ended> =>
  error instanceof Ended
    ? Effect.succeed(error)
    : Effect.map(
        Effect.promise(() => import("./Explaining.ts")),
        ({ endOf }) => endOf(error),
      );

/** Says in a line how a command ended, if it did not end well. */
export const plainly = <A, E, R>(command: Effect.Effect<A, E, R>) =>
  Effect.catchCause(command, (cause): Effect.Effect<never, E | Ended> => {
    const error = Cause.squash(cause);
    if (Schema.is(CliError.ShowHelp)(error) && Array.isReadonlyArrayNonEmpty(error.errors)) {
      return Effect.fail(new Ended({ code: codes.usage }));
    }
    if (isSaid(error)) return Effect.failCause(cause);
    return Effect.flatMap(meaningOf(error), (end) =>
      Effect.andThen(end.says === undefined ? Effect.void : Console.error(end.says), Effect.fail(end)),
    );
  });

/** More than open requests are given to be answered, and less than systemd waits before it kills. */
const longestEnd = "15 seconds";

/**
 * Lets go of what a command holds once it ends, as `Effect.scoped` does, but waits only so long for that. Nothing
 * interrupts whoever lets go, and a job that cannot note how it went while the database is away would try for minutes.
 * What is left then is as after a loss of power, and jobs are taken up again.
 */
export const inTime = <A, E, R>(command: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Scope.make(),
    (scope) => Scope.provide(command, scope),
    (scope, exit) =>
      Effect.forkDetach(Scope.close(scope, exit)).pipe(
        Effect.flatMap((closing) => Effect.timeoutOption(Fiber.join(closing), longestEnd)),
        Effect.flatMap(
          Option.match({
            onNone: () => Console.error(`wsctl ends, although it could not finish everything within ${longestEnd}.`),
            onSome: () => Effect.void,
          }),
        ),
      ),
  );

/** What stands behind an end, for whoever asks for it with `--log-level debug`. */
export const traces = Layer.effectDiscard(
  Effect.addFinalizer(
    Exit.match({
      onFailure: (cause) => Effect.provideService(Effect.logDebug(cause), Logger.LogToStderr, true),
      onSuccess: () => Effect.void,
    }),
  ),
);

const guess = (suggestions: ReadonlyArray<string>): string =>
  Option.match(Array.head(suggestions), { onNone: () => "", onSome: (nearest) => ` Did you mean ${nearest}?` });

const typedWrong = (error: CliError.NonShowHelpErrors): string => {
  switch (error._tag) {
    case "UnknownSubcommand":
      return `There is no command ${error.subcommand}.${guess(error.suggestions)}`;
    case "UnrecognizedOption":
      return `There is no option ${error.option}.${guess(error.suggestions)}`;
    default:
      return pipe(
        error.message,
        String.replaceAll(/\s*\n\s*/g, " "),
        // What a path or a schema says is a sentence of its own, and nothing that was expected.
        String.replace(/Expected: (?:Schema validation failed: |(?=Path ))/u, ""),
        (message) => `${message}.`,
      );
  }
};

const presenter = CliOutput.layerPresenter({
  present: (event) =>
    event._tag === "InvalidInvocation"
      ? Console.error(
          Array.join(
            [...Array.map(event.errors, typedWrong), `See \`${Array.join(event.commandPath, " ")} --help\`.`],
            " ",
          ),
        )
      : CliOutput.defaultPresenter.present(event),
});

/** Mail servers send on what an error says for people, so nothing stands before it. */
const formatter = Layer.effect(
  CliOutput.Formatter,
  Effect.map(TerminalCapabilities.TerminalCapabilities, ({ canColor }) =>
    Struct.assign(CliOutput.defaultFormatter({ colors: canColor }), {
      formatError: ({ message }: CliError.CliError) => message,
    }),
  ),
);

/** What was typed wrong is said in a line as well, and not with the whole help. */
export const layer = Layer.merge(presenter, formatter);
