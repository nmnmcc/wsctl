/**
 * Has a list turn into blocks where it does not fit, whatever is in it. How much room it needs is said before it is drawn
 * (`roomFor`), by what is known of its columns. What stands in them may need more, such as a long word or an amount in
 * another currency, and that is only known once it is there. Then the list says what it has turned out to need.
 */
import { Effect, Number, Option, Stream, String } from "effect";
import { Mount } from "effect/ui";

/** The property with the room that a list needs, in the letters of the page. */
const property = "--room";

const roomOf = (place: HTMLElement): number =>
  Option.getOrElse(Number.parse(place.style.getPropertyValue(property)), () => 0);

export const Fitting = Mount.makeStream("Fitting", {}, (place: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const letter = Number.parse(String.replace("px", "")(getComputedStyle(document.documentElement).fontSize));
        const observer = new ResizeObserver(() => {
          const table = place.querySelector(":scope > table");
          // As blocks it always fits, and says nothing of what it would need.
          if (!(table instanceof HTMLElement) || table.offsetWidth <= place.clientWidth + 1) return;
          const needed = Math.ceil((table.offsetWidth / Option.getOrElse(letter, () => 16)) * 10) / 10;
          if (needed > roomOf(place)) place.style.setProperty(property, `${needed}`);
        });
        observer.observe(place);
        for (const table of place.children) observer.observe(table);
        return observer;
      }),
      (observer) => Effect.sync(() => observer.disconnect()),
    ),
  ),
);
