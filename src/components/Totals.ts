/** What all of a list comes to, in its last row. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import type { Money } from "#domain/Money";

import { Stated } from "./Show.ts";
import type { Wording } from "./Words.ts";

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
        h.th.attrs({ scope: "row", colspan: `${columns - totals.length - after}` }).children(Stated(h, name)),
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
