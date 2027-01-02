/** What was just done can be taken back for a while, by a button in what is told about it. */
import { Array, Context, Effect, Layer, Schema } from "effect";
import { Command, Subscription } from "effect/ui";
import { Toaster } from "effect/ui/kit";

import { Arrive } from "./GoingOn.ts";
import { reversible } from "./Toasts.ts";
import type { Wording } from "./Words.ts";

/** A part of the page that knows what to take back. */
interface Hearer {
  readonly id: string;
  readonly hear: () => void;
}

/** All of them, to whom a press on the button is carried from the edge of the window. */
class Hearers extends Context.Service<Hearers, Set<Hearer>>()("wsctl/components/Hearers") {
  static readonly layer = Layer.sync(this, () => new Set());
}

/** Somebody has pressed the button, which goes away with what was told, so that nothing is taken back twice. */
export class Undo extends Command.Service<Undo>()("Undo", { args: { id: Schema.String } }) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const hearers = yield* Hearers;
      const arrive = yield* Arrive;
      const { close } = yield* Toaster;
      /** Tells everybody who knows what to take back, and says whether there was somebody. */
      const tell = (id: string) =>
        Effect.sync(() => {
          // Whoever has heard it may hear of nothing more.
          const those = Array.filter([...hearers], (hearer) => hearer.id === id);
          Array.forEach(those, ({ hear }) => hear());
          return Array.isReadonlyArrayNonEmpty(those);
        });
      return Effect.fnUntraced(function* ({ id }) {
        yield* close(id);
        if (yield* tell(id)) return;
        // What was told led to another page, which is not there yet.
        yield* arrive({});
        yield* tell(id);
      });
    }),
  ).pipe(Layer.provideMerge(Layer.merge(Hearers.layer, Toaster.layer)));
}

/** Tells what was done, and offers to take it back. */
export const undoable = ({ messages: { common } }: Wording, id: string, message = common.saved) =>
  reversible(id, message, common.undo);

/**
 * Hears of the button, from the moment on in which there is something to take back: a button that is there before
 * somebody hears of it would go away with what was told, and nothing would be taken back. Once nobody would hear of it any
 * more, what was told goes away.
 */
export const undone = <M>(id: string, message: () => M) =>
  Subscription.direct(
    "undone",
    id,
    message,
    (context: Context.Context<Hearers | Toaster>, { emit, enter }: Subscription.DirectControls<() => M, M>) => {
      const hearers = Context.get(context, Hearers);
      // What is to be taken back may have changed since the first time under this name.
      const hearer = { id, hear: () => enter((latest) => emit(latest())) };
      hearers.add(hearer);
      return () => {
        hearers.delete(hearer);
        Effect.runSync(Context.get(context, Toaster).close(id));
      };
    },
  );
