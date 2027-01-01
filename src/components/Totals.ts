/** What all of a list comes to, in its last row. */
import { Array, Result } from "effect";
import type { Html } from "effect/ui/html";

import type { Money } from "#domain/Money";
import type { Sum } from "#localization/Sums";

import type { Wording } from "./Words.ts";

/** What some amounts come to: its parts below each other, and below them all of it, in large. */
export const Reckoning = <M>(h: Html.H<M>, sums: ReadonlyArray<Sum>) => {
  const [totals, parts] = Array.partition(sums, (sum) => (sum.isTotal ? Result.succeed(sum) : Result.fail(sum)));
  return h.div
    .class("stack stack-s")
    .children(
      Array.isReadonlyArrayNonEmpty(parts) &&
        h.ul
          .class("brief")
          .children(...Array.map(parts, ({ label, value }) => h.li.key(label).children(h.span(label), h.span(value)))),
      ...Array.map(totals, ({ label, value }) =>
        h.p.key(label).class("sum-total sum-reckoned").children(h.span(label), h.strong(value)),
      ),
    );
};

/** Each stands below its own column. These are the last ones, but for `after` others, such as one with buttons. */
export const TotalRow = <M>(
  h: Html.H<M>,
  /** How many columns the list has. */
  columns: number,
  name: string,
  totals: Array.NonEmptyReadonlyArray<string>,
  after: number,
) =>
  h.tfoot(
    h.tr
      .class("totals")
      .children(
        h.th.attrs({ scope: "row", colspan: `${columns - totals.length - after}` }).children(name),
        ...Array.map(totals, (total, index) => h.td.key(`${index}`).class("number").children(total)),
        after > 0 && h.td.key("after").attr("colspan", `${after}`),
      ),
  );

/** Amounts of several currencies, which nothing adds up, stand beside each other. */
export const Totals = <M>(
  h: Html.H<M>,
  { format, messages: { document } }: Pick<Wording, "format" | "messages">,
  columns: number,
  amounts: Array.NonEmptyReadonlyArray<Money>,
  name: string = document.total,
) =>
  h.tfoot(
    h.tr.class("totals").children(
      h.th.attrs({ scope: "row", colspan: "2" }).children(name),
      h.td
        .class("number")
        .attr("colspan", `${columns - 2}`)
        .children(
          h.span
            .class("totals-amounts")
            .children(...Array.map(amounts, (amount, index) => h.span.key(`${index}`).children(format.money(amount)))),
        ),
    ),
  );
