/**
 * Whoever writes sends without a way to the button. An event stops at the
 * innermost element that listens for it, and many fields have keys of their
 * own. So the form listens itself, and gets what no field in it has used. The
 * key presses the button, so that nothing is sent by it that the button does
 * not send.
 */
import { Array, Effect, Option, Stream } from "effect";
import { Mount } from "effect/ui";

const sends = (event: KeyboardEvent) =>
  event.key === "Enter" &&
  (event.ctrlKey || event.metaKey) &&
  !(event.altKey || event.shiftKey || event.isComposing || event.repeat || event.defaultPrevented);

const isSending = (control: Element): control is HTMLButtonElement =>
  control instanceof HTMLButtonElement && control.type === "submit";

const pressedIn = (form: HTMLFormElement) => (event: KeyboardEvent) => {
  if (!sends(event)) return;
  event.preventDefault();
  Option.match(Array.findFirst(Array.fromIterable(form.elements), isSending), {
    onNone: () => form.requestSubmit(),
    onSome: (button) => button.click(),
  });
};

export const SentByKey = Mount.makeStream("SentByKey", {}, (form: HTMLFormElement) =>
  Stream.callback<never>(() => {
    const pressed = pressedIn(form);
    return Effect.acquireRelease(
      Effect.sync(() => form.addEventListener("keydown", pressed)),
      () => Effect.sync(() => form.removeEventListener("keydown", pressed)),
    );
  }),
);
