/**
 * Where the focus goes when what has it goes away. A field that stands elsewhere once something was chosen in it, or in
 * which all around it is drawn anew, is still the same field. When a row leaves its list, as when something is ticked off or
 * removed, it is the row that takes its place, and once no row is left the heading above, so that whoever only hears the page knows
 * where they are. In a window in front of the page it is the same. When such a window closes that an entry of a menu has
 * opened, it is the button of the menu.
 * The browser would leave it nowhere, and whoever works with the keyboard would begin at the top again. And when a window
 * opens whose form is still on its way, it goes to the first field once that is there, and does not stay at what closes it.
 * A page that makes something is there for its form alone, so the focus goes to the first field that says nothing yet, as
 * soon as it is there. Keys that are pressed on such a page are meant for the form, and not for what they do elsewhere.
 */
import { Array, Effect, Option } from "effect";

const row = "tr, li";
const reachable = "a[href], button, input, select, textarea";

const heading = "h1, h2, h3, h4, legend";
/** What stands in front of something else, and goes away again. */
const layers = "dialog, [popover], .toast";

/** What is before and after a row, the nearest first, as nobody can ask the row once it is gone. */
const beside = (one: Element): ReadonlyArray<Element> => {
  const all = Array.fromIterable(one.parentElement?.children ?? []);
  const at = all.indexOf(one);
  return [...Array.drop(all, at + 1), ...Array.reverse(Array.take(all, at))];
};

/** All that something stands in, the nearest first. */
const around = (one: Element): ReadonlyArray<Element> => {
  const above = one.parentElement;
  return above === null ? [] : [above, ...around(above)];
};

/** What has the focus on the page, or in something in front of it, or had it before something opened in front of that. */
interface Place {
  /** What it is in, or nothing if that is the page itself. */
  readonly layer: Element | null;
  readonly control: HTMLElement;
  readonly neighbours: ReadonlyArray<Element>;
  readonly around: ReadonlyArray<Element>;
  /** Another page has headings of its own, and there everybody begins at the top. */
  readonly page: string;
}

const isNowhere = () => document.activeElement === document.body;

/** Whether something in front is still there. */
const isOpen = ({ layer }: Place): boolean => layer === null || layer.checkVisibility();

/** A heading takes the focus only when it is given to it. */
const reading = (title: HTMLElement): HTMLElement => {
  title.tabIndex = -1;
  return title;
};

/** The same field, where it stands by now. */
const again = ({ control }: Place): Option.Option<HTMLElement> =>
  control.id === "" ? Option.none() : Option.fromNullishOr(document.getElementById(control.id));

/** Where to go on from what is gone. */
const next = ({ around: above, neighbours, page }: Place): Option.Option<HTMLElement> =>
  Option.orElse(
    Array.findFirst(neighbours, (one) =>
      one.isConnected ? Option.fromNullishOr(one.querySelector<HTMLElement>(reachable)) : Option.none(),
    ),
    () =>
      page === location.pathname
        ? Option.map(
            Array.findFirst(above, (one) =>
              one.isConnected
                ? // What is in front of the page stands in it, too, with a heading that nobody sees while it is closed.
                  Array.findFirst(Array.fromIterable(one.querySelectorAll<HTMLElement>(heading)), (title) =>
                    title.checkVisibility(),
                  )
                : Option.none(),
            ),
            reading,
          )
        : Option.none(),
  );

/** The attribute with which a page says that it makes something, and which of them it is. */
export type Making = "data-making";
const making: Making = "data-making";

/** What is written in, or chosen by what is written. */
const written = "input:not([type=checkbox], [type=radio], [type=file], [type=hidden]), select, textarea";

type Written = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** The first field of a form that says nothing yet, as what is known is filled in already, or else the first of all. */
const firstOf = (page: Element) => {
  const fields = Array.filter(
    Array.fromIterable(page.querySelectorAll<Written>(`form:not([method=get]) :is(${written})`)),
    (field) => field.checkVisibility() && !field.matches(":disabled, :read-only:not(select)"),
  );
  return Option.orElse(
    Array.findFirst(fields, ({ value }) => value === ""),
    () => Array.head(fields),
  );
};

export const minding = Effect.sync(() => {
  /** The place on the page, and then those in what stands in front of each other, the last of which has the focus. */
  let places: ReadonlyArray<Place> = [];
  /** The window that has nothing yet but what closes it, unless somebody has done something meanwhile. */
  let waiting: Element | null = null;
  /** The page that makes something on which somebody is, and whether its form is still to get the focus. */
  let made: { readonly page: string | null; readonly isAwaited: boolean } = { page: null, isAwaited: false };
  const touched = () => {
    waiting = null;
  };
  document.addEventListener("keydown", touched, { capture: true });
  document.addEventListener(
    "pointerdown",
    () => {
      touched();
      made = { ...made, isAwaited: false };
    },
    { capture: true },
  );
  const reached = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return;
    const layer = target.closest(layers);
    // A window that is there to be read begins with its heading, also if the rest of it is still on its way.
    waiting = layer === null || target.matches(heading) || layer.querySelector(".loading") === null ? null : layer;
    const own = target.closest(row);
    const place = {
      layer,
      control: target,
      neighbours: own === null ? [] : beside(own),
      around: around(target),
      page: location.pathname,
    };
    places =
      layer === null
        ? [place]
        : [...Array.takeWhile(places, (one) => one.layer !== layer && (one.layer?.isConnected ?? true)), place];
  };
  document.addEventListener("focusin", ({ target }) => reached(target));
  // Somebody may have been faster than the scripts.
  reached(document.activeElement);
  const begin = () => {
    const main = document.querySelector(`main[${making}]`);
    const page = main?.getAttribute(making) ?? null;
    if (page !== made.page) made = { page, isAwaited: page !== null };
    if (main === null || !made.isAwaited) return;
    Option.map(firstOf(main), (field) => {
      made = { page, isAwaited: false };
      const isAtSomething = main.contains(document.activeElement) || document.querySelector("dialog:modal") !== null;
      if (!isAtSomething) field.focus({ preventScroll: true });
    });
  };
  const goOn = () => {
    begin();
    if (waiting !== null && waiting.querySelector(".loading") === null) {
      const first = waiting.querySelector<HTMLElement>(`.front-body :is(${reachable})`);
      waiting = null;
      first?.focus();
    }
    if (!isNowhere()) return;
    const open = Array.takeWhile(places, isOpen);
    const isBack = open.length < places.length;
    places = open;
    Option.map(Array.last(open), (place) => {
      if (place.control.isConnected) {
        // Whoever has pressed beside everything wants the focus nowhere.
        if (isBack) place.control.focus({ preventScroll: true });
        return;
      }
      places = Array.dropRight(open, 1);
      Option.map(
        Option.orElse(again(place), () => next(place)),
        (other) => other.focus({ preventScroll: true }),
      );
    });
  };
  // A window that closes tells nobody above it, but can be heard on the way there.
  document.addEventListener("close", goOn, { capture: true });
  new MutationObserver(goOn).observe(document.body, { childList: true, subtree: true });
  begin();
});
