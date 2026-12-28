/**
 * How wsctl tells those who run it what it does: a log, and for whoever
 * collects them also traces and metrics. The variables of OpenTelemetry say
 * where they go to.
 */
import { NodeHttpClient } from "@effect/platform-node";
import {
  Array,
  Cause,
  Console,
  Effect,
  ErrorReporter,
  Layer,
  Logger,
  LogLevel,
  Option,
  type Redacted,
  References,
  Stdio,
} from "effect";
import { UrlParams } from "effect/http";
import { Otlp, OtlpSerialization } from "effect/observability";

import packageJson from "../../package.json" with { type: "json" };
import { troubleAt } from "./database/Address.ts";
import { silenceIn } from "./database/Database.ts";
import * as Outages from "./Outages.ts";
import * as Variables from "./Variables.ts";

/** Writes the lines of a moment at once, as a busy server has many of them. */
const lines = Logger.batched(Logger.formatLogFmt, {
  window: "100 millis",
  flush: (several) => Console.log(Array.join(several, "\n")),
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
/** The log is for people in a terminal, and has one line for each event elsewhere, where programs read it. */
const log = Layer.unwrap(
  Effect.gen(function* () {
    const { stdoutIsTerminal } = yield* Stdio.Stdio;
    const own = (yield* stdoutIsTerminal) ? Logger.consolePretty() : yield* lines;
    // Without its address there is no database, and whoever starts wsctl is told so.
    const address = yield* Effect.option(Variables.databaseUrl.config);
    return Logger.layer([calm(address, [own, Logger.tracerLogger])]);
  }),
);

/** Logs what went wrong where the one who asked gets to know only that something did. */
export const reports = ErrorReporter.layer([
  ErrorReporter.make(({ cause, fiber }) => {
    Effect.runForkWith(fiber.context)(Effect.logError("A request failed", cause));
  }),
]);

/**
 * Nothing is sent before `OTEL_EXPORTER_OTLP_ENDPOINT` says where to, and
 * `OTEL_TRACES_EXPORTER`, `OTEL_METRICS_EXPORTER` and `OTEL_LOGS_EXPORTER` say what.
 */
const telemetry = Otlp.layerFromConfig({
  resource: { serviceName: "wsctl", serviceVersion: packageJson.version },
}).pipe(Layer.provide([OtlpSerialization.layerProtobuf, NodeHttpClient.layerUndici]));

/** What stands behind a question mark may be the key of a ticket, a credential, or what someone looks for. */
const discretion = Layer.succeed(UrlParams.CurrentRedactedNames, [/^/u]);

export const layer = Layer.mergeAll(telemetry, reports, discretion).pipe(Layer.provideMerge(log));
