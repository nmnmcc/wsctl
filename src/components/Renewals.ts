/** What is paid again and again after an order: how often, from which day on, and how much. */
import { Array, Option, pipe } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Cycle from "#domain/Cycle";
import { perhaps } from "#domain/Money";
import type { CartQuote } from "#domain/Store";

import type { Wording } from "./Words.ts";

/** How often something is paid, such as "Monthly". Domains can be had for more years than anything else. */
const everyText = ({ format, messages }: Wording, months: number): string =>
  pipe(
    Array.findFirst(Cycle.Recurring.literals, (cycle) => Cycle.monthsOf(cycle) === months),
    Option.match({
      onNone: () => messages.common.returning.years(format.count(months / 12)),
      onSome: (cycle) => messages.vocabulary.cycle[cycle],
    }),
  );

export const returningText = (words: Wording, { from, months, until }: CartQuote["later"][number]): string => {
  const { format, messages } = words;
  const { returning } = messages.common;
  const every = everyText(words, months);
  if (from === null) return returning.onceExpired(every);
  return until === null
    ? returning.from(every, format.day(from))
    : returning.during(every, format.span({ from, until }));
};

export const Renewals = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  words: Wording,
  { currency, later }: Pick<CartQuote, "currency" | "later">,
  /** What else the list says, at its end. */
  ...more: C
) =>
  Array.isReadonlyArrayNonEmpty(later) &&
  h.div
    .class("renewals")
    .children(
      h.p.class("faint small").children(words.messages.common.returning.renewals),
      h.ul
        .class("brief")
        .children(
          ...Array.map(later, (each, index) =>
            h.li
              .key(`${index}`)
              .children(
                h.div.class("written").children(returningText(words, each)),
                h.span
                  .class("number")
                  .children(words.format.money(perhaps(each.isEstimate, { amount: each.amount, currency }))),
              ),
          ),
          ...more,
        ),
    );
