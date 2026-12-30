/** Something among the fields of a form that cannot be filled in there: it is locked, or follows from what is filled in. */
import type { Html } from "effect/ui/html";

import { Field } from "./Control.ts";
import type { Wording } from "./Words.ts";

export const Settled = <M>(
  h: Html.H<M>,
  words: Pick<Wording, "messages">,
  {
    change,
    label,
    name,
    unit,
    value,
  }: {
    readonly name: string;
    readonly label: string;
    readonly value: string;
    /** What stands behind it: what it is counted in, or by what it is settled. */
    readonly unit?: string;
    /** The address where it is changed, if that is a step of its own. */
    readonly change?: string;
  },
) => {
  const id = h.id(name);
  const { common } = words.messages;
  return Field(
    h,
    words,
    { id, label, isRequired: true },
    h.div.class("box").children(
      h.output.id(id).children(value === "" ? "–" : value),
      unit !== undefined && h.span.class("box-unit").children(unit),
      change !== undefined &&
        h.a
          .class("box-unit")
          .attrs({ href: change, "aria-label": common.about(common.edit, label) })
          .children(common.edit),
    ),
  );
};
