/**
 * What wsctl needs and what does not answer at the moment: its database, its files, or another system. Until it is back,
 * all that needs it fails, each time anew. So the log says in a sentence what is away and what to do about it, says so
 * again now and then for as long as that lasts, and at last that it is over.
 */
import { Context, DateTime, Duration, Effect, MutableHashMap, Option, String } from "effect";

import type { ModuleError } from "./modules/ModuleError.ts";

/** Something that is away: since when, when that was said the last time, and when somebody last needed it in vain. */
interface Outage {
  readonly since: number;
  readonly saidAt: number;
  readonly missedAt: number;
}

/** All of them by their names, as the log has them. The whole program knows of the same ones, as its log is one. */
export const Away = Context.Reference<MutableHashMap.MutableHashMap<string, Outage>>("wsctl/server/Outages/Away", {
  defaultValue: () => MutableHashMap.empty(),
});
type Away = MutableHashMap.MutableHashMap<string, Outage>;

export const database = "The database";

/** So often it is said again. */
const pause = Duration.toMillis("1 minute");

/** In whole seconds, as nobody saw it more exactly. */
const lasted = ({ since }: Outage, now: number): string =>
  Duration.format(Duration.seconds(Math.max(1, Math.round((now - since) / 1000))));

/** Notes at a moment that something is away, and answers what the log has to say of it, unless it has just done so. */
export const begun = (away: Away, name: string, says: string, now: number): Option.Option<string> => {
  const before = Option.getOrNull(MutableHashMap.get(away, name));
  const isSaid = before !== null && now - before.saidAt < pause;
  const saidAt = isSaid ? before.saidAt : now;
  MutableHashMap.set(away, name, { since: before?.since ?? now, saidAt, missedAt: now });
  if (isSaid) return Option.none();
  return Option.some(before === null ? says : `${says} It has been so for ${lasted(before, now)}.`);
};

/** Whether the program goes on without what is away. A command that ends with it says so itself, and its log need not. */
export const GoesOn = Context.Reference<boolean>("wsctl/server/Outages/GoesOn", { defaultValue: () => true });

/** Tells the log that something is away, in a sentence of its own. What is done for it is tried again by itself. */
export const began = Effect.fnUntraced(function* (name: string, says: string) {
  const line = begun(yield* Away, name, says, (yield* DateTime.now).epochMilliseconds);
  const level = (yield* GoesOn) ? "Warn" : "Debug";
  yield* Option.match(line, { onNone: () => Effect.void, onSome: (text) => Effect.logWithLevel(level)(text) });
});

/**
 * Tells the log that something is there again, if it was away. Where many need it at once, some still hear for a moment
 * that it is not, and it is only back once nobody has for as long as the caller says.
 */
export const ended = Effect.fnUntraced(function* (name: string, calm = Duration.zero) {
  const away = yield* Away;
  const { epochMilliseconds: now } = yield* DateTime.now;
  const before = MutableHashMap.get(away, name);
  if (Option.isNone(before) || now - before.value.missedAt < Duration.toMillis(calm)) return;
  MutableHashMap.remove(away, name);
  yield* Effect.logInfo(`${name} is back after ${lasted(before.value, now)}.`);
});

/** Notes whether another system answers when it is asked for something. That it refuses to do it is an answer as well. */
export const watched =
  (name: string) =>
  <A, R>(asking: Effect.Effect<A, ModuleError, R>): Effect.Effect<A, ModuleError, R> =>
    asking.pipe(
      Effect.tap(() => ended(name)),
      Effect.tapError(({ detail, reason }) =>
        reason === "Unreachable"
          ? began(name, String.includes(name)(detail) ? detail : `${name} cannot be used: ${detail}`)
          : ended(name),
      ),
    );
