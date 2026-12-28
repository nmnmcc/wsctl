/** A name that is bold while it is chosen, such as that of a view, with how many there are of what it stands for. */
import type { Html } from "effect/ui/html";

/**
 * It has the room for that from the beginning, so that nothing beside it moves once it is chosen. The room is at its end,
 * and not between the name and the number. Between these is a space, or whoever listens hears one word.
 */
export const Steady = <M>(h: Html.H<M>, name: string, count?: string) =>
  h.span
    .class("steady")
    .attrs({ "data-name": name, "data-count": count })
    .children(h.span(name, ...(count === undefined ? [] : [" ", h.span.class("views-count").children(count)])));
