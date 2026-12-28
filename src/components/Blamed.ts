/** Whether anything in a form says by itself what is wrong with it. */
import { Effect, Option } from "effect";
import { Command, Renderer } from "effect/ui";

/**
 * Looks for a field that is marked as wrong, once the form is drawn. One that a refusal is about may not be there: a page
 * can leave it out, or have it in a part that is closed. Where there is no browser, it is taken to be there.
 */
export const SaysWrong = Command.make("SaysWrong", { args: { form: Renderer.Ref } }, ({ form }) =>
  Renderer.Refs.use((refs) => refs.lookup(form)).pipe(
    Effect.map(
      Option.match({
        onNone: () => true,
        onSome: (found) =>
          !("HTMLFormElement" in globalThis) ||
          !(found instanceof HTMLFormElement) ||
          found.querySelector("[aria-invalid=true]") !== null,
      }),
    ),
  ),
);
