/**
 * What a table is called. Whoever goes from one table to the next with a screen reader hears its name and nothing of what
 * stands between them. The heading above it says it already, so no table has to be given one.
 */
import { Array, Effect, Option, Stream } from "effect";
import { Mount } from "effect/ui";

const headings = "h1, h2, h3, h4, legend, summary";
/** What has a heading of its own, which says nothing of what stands after it. */
const parts = "section, article, aside, fieldset, details, dialog, table";

/** The last heading before a table that is not about another part of the page. The title is about all of it, wherever it stands. */
const headingOf = (table: HTMLTableElement): Option.Option<Element> =>
  Array.findLast(
    Array.fromIterable(document.querySelectorAll(headings)),
    (heading) =>
      heading.compareDocumentPosition(table) === Node.DOCUMENT_POSITION_FOLLOWING &&
      (heading.matches("h1") || (heading.closest(parts)?.contains(table) ?? true)),
  );

/** Lets whoever has only a keyboard move a table that is wider than its place. Where all of it is there, no key stops for that. */
const reach = (place: Element, heading: Option.Option<Element>) => () => {
  const isMoved = place.scrollWidth > place.clientWidth + 1;
  if (isMoved === place.hasAttribute("tabindex")) return;
  if (isMoved) {
    place.setAttribute("tabindex", "0");
    place.role = "group";
  } else {
    place.removeAttribute("tabindex");
    place.role = null;
  }
  place.ariaLabelledByElements = isMoved ? Option.toArray(heading) : null;
};

export const CalledByHeading = Mount.makeStream("CalledByHeading", {}, (table: HTMLTableElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const heading = headingOf(table);
        if (table.ariaLabel === null) table.ariaLabelledByElements = Option.toArray(heading);
        const place = table.parentElement;
        // One that has a name of its own can be reached already.
        const isOurs = place !== null && place.matches(".scroll") && place.ariaLabel === null;
        const observer = new ResizeObserver(isOurs ? reach(place, heading) : () => undefined);
        observer.observe(table);
        if (isOurs) observer.observe(place);
        return observer;
      }),
      (observer) => Effect.sync(() => observer.disconnect()),
    ),
  ),
);
