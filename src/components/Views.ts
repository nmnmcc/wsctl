/** Names in a row, of which one is underlined: pages that belong together, or the parts and spans of one page. */
import { Array, Effect, Stream } from "effect";
import { Mount } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Icon, type IconName } from "./Icon.ts";
import { Steady } from "./Steady.ts";

export type ViewLink<M> = {
  readonly label: string;
  /** The language of its name, if that is not the one of the page. */
  readonly lang?: string | undefined;
  /** How many there are, or how many wait. */
  readonly count?: string | undefined;
  /** What there is to know of it before it is opened. */
  readonly mark?: { readonly icon: IconName; readonly label: string } | undefined;
  readonly isCurrent: boolean;
  /** Stands before a way to something that is no view itself. */
  readonly icon?: IconName | undefined;
  /** Tells it from another one that is called the same. */
  readonly key?: string | undefined;
} & ({ readonly href: string } | { readonly onPress: M });

/** Shows the current entry of a row that is wider than its place. Only some browsers do that by themselves. */
const showCurrent = (row: HTMLElement): void => {
  const current = row.querySelector("[aria-current], [aria-pressed=true]");
  if (current === null) return;
  const [all, own] = [row.getBoundingClientRect(), current.getBoundingClientRect()];
  if (own.left < all.left || own.right > all.right)
    row.scrollBy({ left: own.left + own.width / 2 - all.left - all.width / 2, behavior: "instant" });
};

/** Says at which of its ends a row goes on, so that it fades out there. */
const tellEnds = (row: HTMLElement): void => {
  const before = Math.abs(row.scrollLeft);
  const after = row.scrollWidth - row.clientWidth - before;
  // Browsers round what is left of the way.
  row.toggleAttribute("data-before", before > 1);
  row.toggleAttribute("data-after", after > 1);
};

/** On a narrow screen a row begins where its current entry can be read, and shows that there is more beside what fits. */
const Reading = Mount.makeStream("Reading", {}, (row: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const tell = () => tellEnds(row);
        const observer = new ResizeObserver(tell);
        showCurrent(row);
        observer.observe(row);
        row.addEventListener("scroll", tell, { passive: true });
        return { observer, tell };
      }),
      ({ observer, tell }) =>
        Effect.sync(() => {
          observer.disconnect();
          row.removeEventListener("scroll", tell);
        }),
    ),
  ),
);

const drawn = <M>(h: Html.H<M>, look: string, label: string, views: ReadonlyArray<ViewLink<M>>) =>
  h.nav
    .class(look)
    .attr("aria-label", label)
    .onMount(Reading())
    .children(
      ...Array.map(views, (view) => {
        const { count, icon, key = view.label, label: name, mark } = view;
        const inside = [
          icon !== undefined && Icon(h, icon),
          Steady(h, name, count),
          mark !== undefined &&
            h.span
              .class("views-mark", mark.icon === "warning" && "views-mark-bad")
              .attrs({ role: "img", "aria-label": mark.label, title: mark.label })
              .children(Icon(h, mark.icon)),
        ] as const;
        return "href" in view
          ? h.a
              .key(key)
              .class(icon !== undefined && "views-more")
              .attrs({ href: view.href, lang: view.lang, "aria-current": view.isCurrent ? "page" : undefined })
              .children(...inside)
          : h.button
              .key(key)
              .attrs({ type: "button", lang: view.lang, "aria-pressed": `${view.isCurrent}` })
              .on("click", () => view.onPress)
              .children(...inside);
      }),
    );

export const Views = <M>(h: Html.H<M>, label: string, views: ReadonlyArray<ViewLink<M>>) =>
  drawn(h, "views", label, views);

/** Pages of which each has the same in another way, such as a list of something else. */
export const Choices = <M>(h: Html.H<M>, label: string, views: ReadonlyArray<ViewLink<M>>) =>
  drawn(h, "segments", label, views);

/** The pages of one view, below the views. */
export const Within = <M>(h: Html.H<M>, label: string, views: ReadonlyArray<ViewLink<M>>) =>
  drawn(h, "within", label, views);
