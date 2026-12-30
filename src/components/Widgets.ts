/**
 * The widgets of the services that tell people from programs, which the browser loads from them when the operator has one
 * in use. All that wsctl knows of one is what its plugin says, and that it is drawn by `render`, as the first of them was.
 */
import { Duration, Effect, Option, Predicate } from "effect";
import { Digest } from "effect/crypto";

import { proofOf, type Puzzle, type Widget } from "#domain/Captcha";

import { type Solver, work } from "./Proving.ts";
import { loadScript } from "./Script.ts";

/** What each of them calls a widget that it has drawn. */
type Drawn = string | number;

/** What a service offers to a page. One that cannot take a widget away can at least begin again. */
interface Widgets {
  readonly render: (container: HTMLElement, options: object) => Drawn;
  readonly execute?: (drawn: Drawn) => void;
  readonly remove?: (drawn: Drawn) => void;
  readonly reset?: (drawn: Drawn) => void;
}

const mayHave = (value: unknown, name: string) =>
  !Predicate.hasProperty(value, name) || Predicate.isFunction(value[name]);

const isWidgets = (value: unknown): value is Widgets =>
  Predicate.hasProperty(value, "render") &&
  Predicate.isFunction(value.render) &&
  mayHave(value, "execute") &&
  mayHave(value, "remove") &&
  mayHave(value, "reset");

const found = (name: string): Option.Option<Widgets> => {
  const present: unknown = Reflect.get(window, name);
  return isWidgets(present) ? Option.some(present) : Option.none();
};

/** What a script calls once its widgets can be drawn, as some load another one first. */
const ready = "wsctlWidgets";

/** So long that may take. */
const patience = Duration.seconds(10);

const readyOf = (script: string): string => {
  const address = new URL(script);
  address.searchParams.set("onload", ready);
  return address.href;
};

/** The widgets of a service, whose script is loaded once. There are none if it does not come. */
const loaded = ({ name, script }: Widget) =>
  Option.match(found(name), {
    onSome: (widgets) => Effect.succeedSome(widgets),
    onNone: () =>
      Effect.raceFirst(
        Effect.callback<void>((resume) => {
          Reflect.set(window, ready, () => resume(Effect.void));
        }),
        Effect.flatMap(loadScript(readyOf(script)), (hasCome) => (hasCome ? Effect.sleep(patience) : Effect.void)),
      ).pipe(Effect.map(() => found(name))),
  });

/** The texts of the dialog in which a widget asks. */
export interface Said {
  readonly confirmPerson: string;
  readonly close: string;
}

/** The token of the widget, or none if it failed or was closed. */
const tokenOf = ({ opens, options, siteKey }: Widget, widgets: Widgets, said: Said) =>
  Effect.callback<Option.Option<string>>((resume) => {
    const dialog = document.createElement("dialog");
    dialog.className = "person-check";
    dialog.setAttribute("aria-label", said.confirmPerson);
    const container = document.createElement("div");
    // Escape does not reach the dialog while the frame of the service has the focus.
    const closing = document.createElement("button");
    closing.type = "button";
    closing.className = "button";
    closing.textContent = said.close;
    dialog.append(container, closing);
    document.body.append(dialog);
    const end = (token: Option.Option<string>) => {
      if (!dialog.isConnected) return;
      dialog.remove();
      if (widgets.remove === undefined) widgets.reset?.(drawn);
      else widgets.remove(drawn);
      resume(Effect.succeed(token));
    };
    const drawn = widgets.render(container, {
      ...options,
      sitekey: siteKey,
      callback: (token: string) => end(Option.some(token)),
      "error-callback": () => end(Option.none()),
      "expired-callback": () => end(Option.none()),
      "close-callback": () => end(Option.none()),
      "before-interactive-callback": () => {
        if (opens === "asked") dialog.showModal();
      },
    });
    dialog.addEventListener("close", () => end(Option.none()));
    closing.addEventListener("click", () => end(Option.none()));
    // What it asks next opens beside it on the page, which a modal dialog would cover.
    if (opens === "always") dialog.show();
    else widgets.execute?.(drawn);
  });

/** Solves the puzzle of wsctl, or has the widget of the service solved. */
export const solver = (said: Effect.Effect<Said>) =>
  Effect.map(
    Digest.Digest,
    (digest): Solver =>
      (puzzle: Puzzle) =>
        puzzle._tag === "Work"
          ? Effect.asSome(work(digest)(puzzle))
          : loaded(puzzle.widget).pipe(
              Effect.flatMap(
                Option.match({
                  // wsctl tries whether it reaches the service, and has another puzzle if it does not either.
                  onNone: () => Effect.succeedSome("unavailable"),
                  onSome: (present) => Effect.flatMap(said, (now) => tokenOf(puzzle.widget, present, now)),
                }),
              ),
              Effect.map(Option.map((token) => proofOf(puzzle.challenge, token))),
            ),
  );
