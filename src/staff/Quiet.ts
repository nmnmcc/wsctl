/**
 * Keeps single keys from doing anything, for whoever has chosen that in their profile. They are held back before anybody on
 * the page hears of them, so that no page and no shortcut has to ask. What is pressed with the key for commands goes on, and
 * so does what is typed, and what goes to the screen of a machine.
 */
import { Effect, Stream } from "effect";
import { Mount } from "effect/ui";

const typedIn = "input:not([type=checkbox], [type=radio]), select, textarea, [contenteditable], [role=application]";

const holdBack = (event: KeyboardEvent) => {
  const { altKey, ctrlKey, key, metaKey, target } = event;
  // The others have names, such as Escape. A space presses what has the focus.
  const isSingle = key.length === 1 && key !== " " && !altKey && !ctrlKey && !metaKey;
  const isTyped = target instanceof Element && target.closest(typedIn) !== null;
  if (isSingle && !isTyped) event.stopImmediatePropagation();
};

export const Quiet = Mount.makeStream("Quiet", {}, () =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listening = new AbortController();
        window.addEventListener("keydown", holdBack, { capture: true, signal: listening.signal });
        return listening;
      }),
      (listening) => Effect.sync(() => listening.abort()),
    ),
  ),
);
