/**
 * A page stays where it is while something opens in front of it, and once that is closed. The address says what is open, so
 * that each of the two is a step to another address, and after such a step the router would show the top of the page.
 */
import { Array, Effect, Option } from "effect";
import { Router } from "effect/ui";

/** What the address calls all that can open in front of the page. */
const fronts = (): ReadonlyArray<string> =>
  Array.flatMap(Array.fromIterable(document.querySelectorAll<HTMLElement>("dialog[data-name]")), ({ dataset }) =>
    Option.toArray(Option.fromNullishOr(dataset["name"])),
  );

/** Which page it is, whatever is in front of it. */
const pageOf = (address: string, open: ReadonlyArray<string>): string => {
  const { hash, pathname, searchParams } = new URL(address, "https://here.invalid");
  for (const name of open) searchParams.delete(name);
  searchParams.sort();
  return `${pathname}?${searchParams}${hash}`;
};

const isBehind = (from: string, to: string): boolean => {
  const open = fronts();
  return pageOf(from, open) === pageOf(to, open);
};

/** What a page does by itself, such as to close a form that was sent. */
export const stepping = Router.Push.toLayer(
  Effect.map(
    Router.Router,
    (router) =>
      ({ route, ...options }) =>
        router.push(route, {
          ...(isBehind(router.location().url, router.routes.print(route)) ? { scroll: false } : {}),
          ...options,
        }),
  ),
);

/** The router asks a link whether the page stays where it is, so the link says so for as long as it is pressed. */
export const marking = Effect.sync(() =>
  document.addEventListener(
    "click",
    ({ target }) => {
      const link = target instanceof Element ? target.closest("a") : null;
      if (link === null || link.closest("[data-scroll]") !== null || !isBehind(location.href, link.href)) return;
      link.dataset["scroll"] = "false";
      window.addEventListener("click", () => link.removeAttribute("data-scroll"), { once: true });
    },
    { capture: true },
  ),
);
