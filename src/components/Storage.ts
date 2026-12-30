/** What the browser keeps for this site. */
import { Context, Effect, Layer, Stream } from "effect";
import { KeyValueStore } from "effect/persistence";

const nothing = Effect.fail(
  new KeyValueStore.KeyValueStoreError({ method: "any", message: "The browser keeps nothing for this site" }),
);

/** If it must not keep anything, each attempt fails, so that nobody takes something for kept that goes with the page. */
const storageIn = (kept: () => Storage) =>
  KeyValueStore.layerStorage(kept).pipe(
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

/** What is gone once the window is closed, as befits whoever has not said who they are: others may use the browser after them. */
export class UntilClosed extends Context.Service<UntilClosed, KeyValueStore.KeyValueStore>()(
  "components/Storage/UntilClosed",
) {
  static readonly in = <E, R>(place: Layer.Layer<KeyValueStore.KeyValueStore, E, R>) =>
    Layer.effect(this, KeyValueStore.KeyValueStore).pipe(Layer.provide(place));
}

/** What stays there after the window is closed, and what does not. */
export const storage = Layer.merge(
  storageIn(() => window.localStorage),
  UntilClosed.in(storageIn(() => window.sessionStorage)),
);

/** The same where there is no browser, for as long as something runs. */
export const untilItEnds = Layer.merge(
  KeyValueStore.layerMemory,
  UntilClosed.in(Layer.fresh(KeyValueStore.layerMemory)),
);

/** Tells each time that another window has changed what is kept under a key. */
export const changedElsewhere = (key: string): Stream.Stream<StorageEvent> =>
  "document" in globalThis
    ? Stream.filter(Stream.fromEventListener<StorageEvent>(window, "storage"), (event) => event.key === key)
    : Stream.empty;
