/** One of few that are compared by more than their names, such as by what they cost and how long they last. Each is a row. */
import type { Array } from "effect";
import type { Html } from "effect/ui/html";

import { type Column, Rows } from "./Table.ts";
import type { Wording } from "./Words.ts";

/** One of them, and why it cannot be chosen, if that is so. */
interface Choice<A extends string> {
  readonly value: A;
  readonly label: string;
  readonly hindrance?: string | undefined;
}

export const RadioRows = <M, A extends string, Row extends Choice<A>>(
  h: Html.H<M>,
  words: Wording,
  {
    columns,
    label,
    name,
    onPick,
    rows,
    value,
  }: {
    /** What is chosen, which is also what the column of the names is called. */
    readonly label: string;
    readonly name: string;
    readonly rows: Array.NonEmptyReadonlyArray<Row>;
    readonly value: A;
    readonly onPick: (value: A) => M;
    /** What else is known of each. */
    readonly columns: ReadonlyArray<Column<Row, string>>;
  },
) =>
  h.div.attrs({ role: "radiogroup", "aria-label": label }).children(
    Rows(h, words, {
      rows,
      key: (row) => row.value,
      columns: [
        {
          name: label,
          cell: (row) =>
            h.label.class("check check-row").children(
              h.input
                .attrs({ type: "radio", name, value: row.value })
                .checked(row.value === value)
                .disabled(row.hindrance !== undefined)
                .on("change", () => onPick(row.value)),
              h.span
                .class("check-text")
                .children(row.label, row.hindrance !== undefined && h.span.class("field-hint").children(row.hindrance)),
            ),
        },
        ...columns,
      ],
    }),
  );
