/** What a form for something holds that only the panel of a service does, on the pages of both sides. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import type { Deed, DeedChoice, DeedOrder } from "#domain/Modules";

import { Copyable } from "./Copyable.ts";
import type * as Fields from "./Fields.ts";
import type * as Form from "./Form.ts";
import { Facts, Notice } from "./Show.ts";
import type { Wording } from "./Words.ts";

/** Whether there is all that it takes: one of the things that can be chosen, if something is to be. */
export const isReady = ({ choice }: Pick<Deed, "choice">, { choice: chosen }: DeedOrder): boolean =>
  choice === null || chosen !== null;

/** What comes of it, and what is chosen for it. */
export const DeedFields = <M, Whole extends DeedOrder>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields.Fields<M, Whole>,
  cell: Form.Cell<DeedOrder["choice"], Whole>,
  { choice, hint }: Deed,
  offered: ReadonlyArray<DeedChoice>,
) => [
  hint !== null && h.p(words.translate(hint)),
  choice !== null &&
    (Array.isReadonlyArrayEmpty(offered)
      ? Notice(h, "info", words.messages.machine.nothingToChoose)
      : fields.optionalSelect(cell, {
          label: words.translate(choice),
          options: Array.map(offered, ({ id, name }) => ({ value: id, label: name })),
        })),
];

/** What the panel has told, which is seen once. */
export const DeedSecret = <M>(h: Html.H<M>, words: Wording, { label, secret: called }: Deed, secret: string) =>
  Facts(h, [[words.translate(called ?? label), Copyable(h, { key: "secret", props: { text: secret } })]]);
