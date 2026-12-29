/** What the browser keeps for this site, also after the window is closed. */
import { Effect, Layer, Stream } from "effect";
import { KeyValueStore } from "effect/persistence";

const nothing = Effect.fail(
  new KeyValueStore.KeyValueStoreError({ method: "any", message: "The browser keeps nothing for this site" }),
);

/** If it must not keep anything, each attempt fails, so that nobody takes something for kept that goes with the window. */
export const storage = KeyValueStore.layerStorage(() => window.localStorage).pipe(
  Layer.catchCause(() =>
    Layer.succeed(
      KeyValueStore.KeyValueStore,
      KeyValueStore.makeStringOnly({
        get: () => nothing,
        set: () => nothing,
        remove: () => nothing,
        clear: nothing,
        keys: nothing,
        size: nothing,
      }),
    ),
  ),
);

/** Tells each time that another window has changed what is kept under a key. */
export const changedElsewhere = (key: string): Stream.Stream<StorageEvent> =>
  "document" in globalThis
    ? Stream.filter(Stream.fromEventListener<StorageEvent>(window, "storage"), (event) => event.key === key)
    : Stream.empty;
