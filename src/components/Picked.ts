/**
 * Tells what somebody has selected in a text, once they let go of the mouse. By keyboard and by touch a selection grows
 * step by step, and nothing says when it is complete.
 */
import { Stream, String } from "effect";
import { Mount } from "effect/ui";

export const Picked = Mount.makeStream("Picked", {}, (area: HTMLTextAreaElement) =>
  Stream.fromEventListener<PointerEvent>(area, "click").pipe(
    Stream.filter(({ pointerType }) => pointerType !== "touch"),
    Stream.map(() => String.slice(area.selectionStart, area.selectionEnd)(area.value)),
    Stream.filter(String.isNonEmpty),
  ),
);
