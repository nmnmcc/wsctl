/**
 * Tells a plugin of what happened, after it happened: as a job, which is tried
 * again as any other. How it went stands in the log of calls, so that a plugin
 * that fails is seen to do so while it is told again, whatever it fails with.
 */
import { Array, Cause, Duration, Effect, Option, Schema } from "effect";

import { Refused } from "#domain/Errors";
import type { ActivityId } from "#domain/Ids";
import type { Listener as Who } from "#domain/Modules";

import { Database } from "../database/Database.ts";
import * as Modules from "../Modules.ts";
import { unreachable } from "../modules/ModuleError.ts";
import { asked, inquiry } from "../Operation.ts";
import { type Listener, Listeners } from "./Loader.ts";

/** How long a plugin may take for one activity. One that does not come to an end holds up the others until then. */
const patience = Duration.minutes(2);

const isRefused = Schema.is(Refused);

/** What staff read of a failure. Nothing that a listener fails with is meant for anybody else, not even a rule of wsctl. */
const saidOf = (cause: Cause.Cause<unknown>): string => {
  const error = Option.getOrUndefined(Cause.findErrorOption(cause));
  return isRefused(error)
    ? `Refused: ${Array.join(error.detail === undefined ? [error.rule] : [error.rule, error.detail], ", ")}`
    : (Modules.answerIn(cause) ?? "Fault: it stopped by itself");
};

/** What listens there, if it is on. */
const listenerOf = Effect.fnUntraced(function* ({ as, name }: Who) {
  if (as === "connector") return yield* Modules.connector(name);
  const listener = (yield* Listeners).get(name);
  return listener !== undefined && (yield* Modules.isOn(name)) ? Option.some(listener) : Option.none();
});

/** What the log of calls says was done, before the name of the event. So it tells a plugin from a connector of its name. */
export const deeds = { plugin: "hear", connector: "tell" } satisfies Record<Who["as"], string>;

/** Has a plugin or a connector hear of an activity. One that is switched off, or gone since, hears nothing. */
export const hear = Effect.fn("Listening.hear")(function* (who: Who, id: ActivityId) {
  const { as, name } = who;
  const listener: Option.Option<Pick<Listener, "hear">> = yield* listenerOf(who);
  if (Option.isNone(listener)) return;
  const { read } = yield* Database;
  const {
    activity,
    createdAt: at,
    ...entry
  } = yield* inquiry(
    asked(
      read.query.activities.findFirst({
        where: { id },
        columns: {
          id: true,
          activity: true,
          customerId: true,
          userId: true,
          actor: true,
          actorId: true,
          createdAt: true,
        },
      }),
    ),
  );
  if (activity._tag === "HookTested") return;
  yield* listener.value.hear({ ...entry, activity, at }).pipe(
    Effect.timeoutOrElse({
      duration: patience,
      orElse: () => unreachable("The plugin did not come to an end within two minutes."),
    }),
    Effect.withSpan("Plugin.hear", { attributes: { plugin: name, activity: activity._tag } }),
    Modules.noted(
      { module: name, action: `${deeds[as]} ${activity._tag}`, request: "" },
      { customerId: entry.customerId, matters: [] },
      saidOf,
    ),
  );
});
