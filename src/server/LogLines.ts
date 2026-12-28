/**
 * How the log says things, whoever writes it down. Nothing here needs more than Effect, as what makes pages uses it, and
 * the demo does so in a browser.
 */
import {
  Array,
  Cause,
  Formatter,
  Logger,
  LogLevel,
  Option,
  Predicate,
  Record,
  type Redacted,
  References,
  Result,
} from "effect";

import { troubleAt } from "./database/Address.ts";
import { silenceIn } from "./database/Database.ts";
import * as Outages from "./Outages.ts";

const written = (value: unknown): string => {
  const text = Predicate.isString(value) ? value : Formatter.format(value, { space: 0 });
  return /^[^\s"=]+$/u.test(text) ? text : Formatter.formatJson(text);
};

/** What is said beside a sentence, by the names that its parts have. Of an error that is why something went wrong. */
const fieldsOf = (detail: unknown): ReadonlyArray<string> =>
  Predicate.isError(detail)
    ? [`reason=${written(detail.message)}`]
    : Predicate.isObject(detail)
      ? Array.map(Record.toEntries({ ...detail }), ([name, value]) => `${name}=${written(value)}`)
      : [`detail=${written(detail)}`];

/** A line of names and values, in which each name stands once: programs that read such lines know one message. */
export const line = Logger.make((entry): string => {
  const [sentences, details] = Array.partition(Array.ensure(entry.message), (part) =>
    Predicate.isString(part) ? Result.succeed(part) : Result.fail(part),
  );
  const message = Array.join(sentences, " ");
  return Array.join([Logger.formatLogFmt.log({ ...entry, message }), ...Array.flatMap(details, fieldsOf)], " ");
});

type Loggers = ReadonlyArray<Logger.Logger<unknown, void>>;

const tell = (loggers: Loggers, entry: Logger.Options<unknown>) =>
  Array.forEach(loggers, (logger) => logger.log(entry));

/** Tells only whoever asks for details. */
const whisper = (loggers: Loggers, entry: Logger.Options<unknown>) =>
  LogLevel.isGreaterThanOrEqualTo("Debug", entry.fiber.getRef(References.MinimumLogLevel))
    ? tell(loggers, { ...entry, logLevel: "Debug" })
    : undefined;

/**
 * While the database is away, everything that wants something of it fails, also within Effect itself, and each time with
 * all that stood in the way. The log says in a sentence that it is away. The rest is there for whoever asks for details.
 */
export const calm = (address: Option.Option<Redacted.Redacted>, loggers: Loggers) =>
  Logger.make((entry) => {
    const { cause, date, fiber, message } = entry;
    const silence = Array.findFirst([cause, ...Array.ensure(message)], (one) => silenceIn(one));
    if (Option.isNone(silence)) return tell(loggers, entry);
    const sentence = Option.match(address, {
      onNone: () => silence.value.message,
      onSome: (at) => troubleAt(at, silence.value),
    });
    Option.map(Outages.begun(fiber.getRef(Outages.Away), Outages.database, sentence, date.getTime()), (says) =>
      tell(loggers, { ...entry, message: says, cause: Cause.empty, logLevel: "Error" }),
    );
    return whisper(loggers, entry);
  });

/**
 * For what makes a page. What Effect warns of there is for whoever writes its parts, such as that one with a secret is made
 * anew in the browser, and is told once for each. Whoever runs wsctl can do nothing about it.
 */
export const discreet = (loggers: Loggers) =>
  Logger.make((entry) => (entry.logLevel === "Warn" ? whisper(loggers, entry) : tell(loggers, entry)));
