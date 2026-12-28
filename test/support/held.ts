/** What the memory still holds once all is gone that nothing leads to any more. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Only V8 knows.
import { queryObjects } from "node:v8";

import { Array, Effect, Predicate } from "effect";
import { TestClock } from "effect/testing";

/** What was looked at in one turn of the event loop stays until its end. */
const later = Effect.sleep("1 millis").pipe(TestClock.withLive);

/** How many objects there are of a class. To count them, V8 lets go of all others first. */
export const objectsOf = (type: Parameters<typeof queryObjects>[0]) =>
  Effect.andThen(
    later,
    Effect.sync(() => queryObjects(type, { format: "count" })),
  );

/** How many of these are still there. */
export const stillThere = (all: ReadonlyArray<WeakRef<object>>) =>
  Effect.map(objectsOf(WeakRef), () => Array.countBy(all, (one) => Predicate.isNotUndefined(one.deref())));
