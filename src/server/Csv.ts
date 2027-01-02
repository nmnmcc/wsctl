/** Tables of what wsctl knows, as files for spreadsheets, and tables for wsctl to read again. */
import { Array, type Effect, Match, Stream, String } from "effect";

import * as Amount from "#domain/Amount";
import type { NamedModules } from "#domain/Modules";
import * as Rate from "#domain/Rate";
import type { Cell } from "#domain/Reports";
import { cellText } from "#localization/Cells";
import { decimalOf, forPrograms, forSpreadsheets, written } from "#localization/Sheets";

import type { Wording } from "./Wording.ts";

/** A table for wsctl to read again, or for another program: every text as it is, but none that does anything. */
export const plain = (rows: Array.NonEmptyReadonlyArray<ReadonlyArray<string>>): Effect.Effect<Uint8Array> =>
  Stream.mkUint8Array(written(Stream.fromIterable(rows), forPrograms));

/** A value in a form that a spreadsheet can reckon with. */
const fieldOf =
  (wording: Wording, modules: NamedModules, decimal: string) =>
  (cell: Cell): string => {
    const number = String.replace(".", decimal);
    return Match.value(cell).pipe(
      Match.tags({
        Count: ({ value }) => `${value}`,
        Decimal: ({ value }) => number(`${value}`),
        Money: ({ value: { amount, currency } }) => number(Amount.format(amount, currency.decimals)),
        Rate: ({ value }) => `${number(Rate.format(value))}%`,
        Day: ({ value }) => value,
        Month: ({ value }) => String.slice(0, 7)(value),
      }),
      Match.orElse((other) => cellText(other, wording, modules)),
    );
  };

export const encode = <E, R>(
  titles: ReadonlyArray<string>,
  rows: Stream.Stream<ReadonlyArray<Cell>, E, R>,
  wording: Wording,
  modules: NamedModules,
): Stream.Stream<Uint8Array, E, R> => {
  const decimal = decimalOf(wording.format.locale);
  return written(
    Stream.concat(Stream.succeed(titles), Stream.map(rows, Array.map(fieldOf(wording, modules, decimal)))),
    forSpreadsheets(decimal),
  );
};
