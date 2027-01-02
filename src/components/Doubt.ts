/** What cannot be taken back is asked for once more before. */
import { Array, Schema, String } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Button } from "./Button.ts";
import { Dialog } from "./Dialog.ts";
import type { Wording } from "./Words.ts";

/** What people are asked before it is done, and what follows from it if the question does not say that already. */
export const Doubt = Schema.Struct({
  question: Schema.String,
  /** All that it is done to, where the page is about one of them only. */
  items: Schema.optionalKey(Schema.Array(Schema.String)),
  consequence: Schema.optional(Schema.String),
  /** Whether nothing is lost by it, as with an order. The look of a button within a line of a list does not say so. */
  isHarmless: Schema.optionalKey(Schema.Boolean),
});
export type Doubt = typeof Doubt.Type;

/** What the way back is called. Beside something that cancels an order or a service, nobody would know which of both does that. */
export const wayBack = ({ back, cancel }: Wording["messages"]["common"], label: string): string =>
  String.includes(cancel)(label) ? back : cancel;

/** The question in front of the page. The focus is on the way back, as someone who presses twice should lose nothing. */
export const Doubting = <M, Others extends View.Children<M>>(
  h: Html.H<M>,
  words: Pick<Wording, "messages">,
  {
    doubt: { consequence, items = [], question },
    isBad,
    isOpen,
    label,
    onClosed,
    onConfirmed,
  }: {
    readonly doubt: Doubt;
    readonly isOpen: boolean;
    /** Whether it destroys something. */
    readonly isBad: boolean;
    /** What it does, in the words of the button that asked for it. */
    readonly label: string;
    readonly onClosed: M;
    readonly onConfirmed: M;
  },
  /** What else can be done instead. It comes first. */
  ...others: Others
) =>
  Dialog(
    h,
    words,
    { title: question, isOpen, isQuestion: true, onClosed },
    Array.isReadonlyArrayNonEmpty(items) &&
      // Two servers of one kind have the same name.
      h.ul.children(...Array.map(items, (item, index) => h.li.key(`${index}`).children(item))),
    consequence !== undefined && h.p(consequence),
    h.div.class("finish").children(
      ...others,
      Button(h, { label, look: isBad ? "bad" : "main", onPress: onConfirmed }),
      // While it is closed it asks for nothing, or the page that somebody comes to would not get the focus.
      Button(h, { label: wayBack(words.messages.common, label), onPress: onClosed }).attr(
        "autofocus",
        isOpen ? "" : undefined,
      ),
    ),
  );
