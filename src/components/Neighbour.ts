/**
 * Where the focus goes when what has it goes away. When a row leaves its list, as when something is ticked off or removed,
 * that is the row that takes its place, and when a window closes that an entry of a menu has opened, the button of the menu.
 * The browser would leave it nowhere, and whoever works with the keyboard would begin at the top again. And when a window
 * opens whose form is still on its way, it goes to the first field once that is there, and does not stay at what closes it.
 */
import { Array, Effect, Option } from "effect";

const row = "tr, li";
const reachable = "a[href], button, input, select, textarea";

/** What of the page is before and after a row, the nearest first, as nobody can ask the row once it is gone. */
const beside = (one: Element): ReadonlyArray<Element> => {
  const all = Array.fromIterable(one.parentElement?.children ?? []);
  const at = all.indexOf(one);
  return [...Array.drop(all, at + 1), ...Array.reverse(Array.take(all, at))];
};

/** The control of the page that has the focus, or had it before something opened in front of the page. */
interface Place {
  readonly control: HTMLElement;
  readonly neighbours: ReadonlyArray<Element>;
}

const isNowhere = () => document.activeElement === document.body;

export const minding = Effect.sync(() => {
  let last: Place | null = null;
  /** What has the focus in front of the page. */
  let front: HTMLElement | null = null;
  /** The window that has nothing yet but what closes it, unless somebody has done something meanwhile. */
  let waiting: Element | null = null;
  const touched = () => {
    waiting = null;
  };
  document.addEventListener("keydown", touched, { capture: true });
  document.addEventListener("pointerdown", touched, { capture: true });
  const reached = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return;
    const around = target.closest("dialog, [popover]");
    front = around === null ? null : target;
    waiting = around?.querySelector(".loading") === null ? null : around;
    if (front !== null) return;
    const own = target.closest(row);
    last = { control: target, neighbours: own === null ? [] : beside(own) };
  };
  document.addEventListener("focusin", ({ target }) => reached(target));
  // Somebody may have been faster than the scripts.
  reached(document.activeElement);
  const goOn = () => {
    if (waiting !== null && waiting.querySelector(".loading") === null) {
      const first = waiting.querySelector<HTMLElement>(`.front-body :is(${reachable})`);
      waiting = null;
      first?.focus();
    }
    if (last === null || !isNowhere()) return;
    const { control, neighbours } = last;
    if (control.isConnected) {
      // Whoever has pressed beside everything wants the focus nowhere.
      if (front === null || front.checkVisibility()) return;
      front = null;
      control.focus({ preventScroll: true });
      return;
    }
    last = null;
    const next = Array.findFirst(neighbours, (one) =>
      one.isConnected ? Option.fromNullishOr(one.querySelector<HTMLElement>(reachable)) : Option.none(),
    );
    Option.map(next, (other) => other.focus({ preventScroll: true }));
  };
  // A window that closes tells nobody above it, but can be heard on the way there.
  document.addEventListener("close", goOn, { capture: true });
  new MutationObserver(goOn).observe(document.body, { childList: true, subtree: true });
});
