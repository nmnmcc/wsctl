/** Listens to all that those who run wsctl can read, so that a test finds what nobody may read there. */
import { Array, Cause, Exit, Formatter, Layer, Logger, References, Tracer } from "effect";

/** All that a log and a collector of traces are told, with the details that nobody sees unless they ask for them. */
export const watching = (...own: ReadonlyArray<Logger.Logger<unknown, void>>) => {
  const all = Array.empty<string>();
  const written = (value: unknown) => all.push(Formatter.format(value));
  const logger = Logger.make(({ cause, fiber, logLevel, message }) => {
    written([logLevel, message, fiber.getRef(References.CurrentLogAnnotations), Cause.pretty(cause)]);
  });
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      const end = span.end.bind(span);
      span.end = (at, exit) => {
        end(at, exit);
        const cause = Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";
        written([span.name, [...span.attributes], span.events, cause]);
      };
      return span;
    },
  });
  const watched = Layer.mergeAll(
    Logger.layer([...own, logger]),
    Layer.succeed(Tracer.Tracer, tracer),
    Layer.succeed(References.MinimumLogLevel, "All"),
  );
  return { all, watched };
};
