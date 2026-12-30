/**
 * What a table is called. Whoever goes from one table to the next with a screen reader hears its name and nothing of what
 * stands between them. The heading above it says it already, so no table has to be given one.
 */
import { Array, Effect, Option } from "effect";
import { Component, Mount } from "effect/ui";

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

export const CalledByHeading = Mount.make("CalledByHeading", {}, (table: HTMLTableElement) =>
  Effect.sync(() => {
    if (table.ariaLabel === null) table.ariaLabelledByElements = Option.toArray(headingOf(table));
    return Component.noop;
  }),
);
