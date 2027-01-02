/**
 * What is off does nothing when it is pressed. It is still found by the keyboard and only says of itself that it is off, so a
 * browser would press it like anything else, and send the form around it. Enter in a field presses the button of its form, too.
 */
import { Effect } from "effect";

/** Nobody hears of a press on what is off. So no button has to ask before it does something. */
export const heeding = Effect.sync(() =>
  window.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element) || event.target.closest("[aria-disabled=true]") === null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true },
  ),
);
