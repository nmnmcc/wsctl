/**
 * The arrow keys lead through what opens below a button, and Home and End to its ends. Otherwise they would scroll the page
 * behind it, where the focus still is once the browser has opened it.
 */
import { Array, Effect, Option, Stream } from "effect";
import { Mount } from "effect/ui";

const reachable = "a[href], button, input";

/** Where a key leads from the entry at a place, or from before the first one. */
const steps: Readonly<Record<string, (at: number, last: number) => number>> = {
  ArrowDown: (at, last) => (at === last ? 0 : at + 1),
  ArrowUp: (at, last) => (at <= 0 ? last : at - 1),
  Home: () => 0,
  End: (_, last) => last,
};

export const Walking = Mount.makeStream("Walking", {}, (body: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listening = new AbortController();
        const walk = (event: KeyboardEvent) => {
          const step = steps[event.key];
          const { target } = event;
          if (step === undefined || !body.matches(":popover-open") || !(target instanceof HTMLElement)) return;
          // What has a use for these keys itself, such as the choices of one group, keeps it.
          if (target.matches("input:not([type=checkbox]), select, textarea")) return;
          const entries = Array.filter(Array.fromIterable(body.querySelectorAll<HTMLElement>(reachable)), (entry) =>
            entry.checkVisibility(),
          );
          event.preventDefault();
          const next = Array.get(entries, step(entries.indexOf(target), entries.length - 1));
          Option.map(next, (entry) => entry.focus());
        };
        // Its button stands beside it.
        body.parentElement?.addEventListener("keydown", walk, { signal: listening.signal });
        return listening;
      }),
      (listening) => Effect.sync(() => listening.abort()),
    ),
  ),
);
