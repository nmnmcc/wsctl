/**
 * What a page calls that which is lost with a step, and the button that saves it. Only the page knows the names of the
 * parts of a form, and what its button does, so both are read there once somebody is asked.
 */
import { Array, Effect, Option, pipe, Schema, String } from "effect";
import { Command } from "effect/ui";

/** What a form that is not saved has on it: the IDs of the controls of what was changed, one after another. */
export const changedMark = "data-changed";

export const Lost = Schema.Struct({
  names: Schema.Array(Schema.String),
  /** What the button says that saves all of it, if there is one. */
  way: Schema.NullOr(Schema.String),
});
export type Lost = typeof Lost.Type;

/** What is in front of a page goes with any step, and the rest of the page only with one to another page. */
const Reach = { args: { isElsewhere: Schema.Boolean } };

const formsIn = ({ isElsewhere }: { readonly isElsewhere: boolean }) =>
  "document" in globalThis
    ? Array.filter(
        [...document.querySelectorAll<HTMLFormElement>(`form[${changedMark}]`)],
        (form) => isElsewhere || form.closest("dialog") !== null,
      )
    : [];

const buttonOf = (form: HTMLFormElement) =>
  Option.fromNullishOr(form.querySelector<HTMLButtonElement>("button[type=submit]:enabled"));

/**
 * The name of the field that a control is in, without the mark of those that can be left out. A list has no control of its
 * own. It is called as the group of its entries is, or else as the part of the page that they are in.
 */
const nameAt = (form: HTMLFormElement, id: string): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(
      form
        .querySelector(`[id="${CSS.escape(id)}"]`)
        ?.closest(".field")
        ?.querySelector(".field-label"),
    ),
    Option.orElse(() => {
      const entry = form.querySelector(`[id^="${CSS.escape(id)}_"]`);
      return Option.fromNullishOr(
        entry?.closest("fieldset")?.querySelector(".field-label") ?? entry?.closest("section")?.querySelector("h2, h3"),
      );
    }),
    Option.flatMap((name) => Option.fromNullishOr(name.firstChild?.textContent)),
    Option.map(String.trim),
    Option.filter(String.isNonEmpty),
  );

export const SeeLost = Command.make("SeeLost", Reach, (reach) =>
  Effect.sync((): Lost => {
    const forms = formsIn(reach);
    const [form] = forms;
    return {
      names: Array.dedupe(
        Array.flatMap(forms, (each) =>
          Array.flatMap(String.split(each.getAttribute(changedMark) ?? "", " "), (id) =>
            Option.toArray(nameAt(each, id)),
          ),
        ),
      ),
      // Whoever saves one of several would lose the others.
      way:
        form === undefined || forms.length > 1
          ? null
          : Option.getOrNull(Option.map(buttonOf(form), (button) => String.trim(button.textContent))),
    };
  }),
);

/** Presses that button. */
export const SaveLost = Command.make("SaveLost", Reach, (reach) =>
  Effect.sync(() => {
    for (const form of formsIn(reach)) Option.map(buttonOf(form), (button) => form.requestSubmit(button));
  }),
);
