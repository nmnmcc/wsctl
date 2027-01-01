/** The lists of a customer as files for a spreadsheet, in the words of whoever asks. */
import { Array, Effect, Record, Stream } from "effect";

import type { CustomerSession } from "#domain/Access";
import type { Cell } from "#domain/Reports";

import { encode } from "./Csv.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import { type Wording, wordingFor } from "./Wording.ts";

/** Whether somebody will rather pay another amount than the one in the row. */
const isEstimate = (cells: Readonly<Record<string, Cell>>): boolean =>
  Record.some(cells, (cell) => cell._tag === "Money" && cell.value.isEstimate === true);

/**
 * A row has a cell for each of the columns, whose names are those of the reports. Estimates are told from other amounts in a
 * column of their own, as a number with a sign before it would be none to a spreadsheet.
 */
export const table = Effect.fn("OwnFiles.table")(function* <
  const Column extends keyof Wording["messages"]["report"]["column"],
>(
  session: CustomerSession,
  name: string,
  columns: ReadonlyArray<Column>,
  rowsIn: (wording: Wording) => ReadonlyArray<Readonly<Record<Column, Cell>>>,
) {
  const { settings, today } = yield* Office;
  const wording = yield* wordingFor(session, settings);
  const { column: names } = wording.messages.report;
  const rows = rowsIn(wording);
  const isMarked = Array.some(rows, isEstimate);
  return {
    name: `${name}-${today}.csv`,
    type: "text/csv; charset=utf-8",
    content: encode(
      [...Array.map(columns, (column) => names[column]), ...(isMarked ? [names.isEstimate] : [])],
      Stream.fromIterable(
        Array.map(rows, (cells) => [
          ...Array.map(columns, (column) => cells[column]),
          ...(isMarked ? [{ _tag: "Answer", value: isEstimate(cells) } as const] : []),
        ]),
      ),
      wording,
      yield* Modules.namedOpenly,
    ),
  };
});
