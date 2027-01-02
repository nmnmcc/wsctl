/** Percentages that depend on a number, as plugins are told them: one text, with a line for each step. */
import { Array, Option, pipe, String } from "effect";

import * as Rate from "./Rate.ts";

/** A percentage and the number from which it counts. Either is missing while somebody fills in the step. */
export interface Step {
  readonly from: number | null;
  readonly rate: number | null;
}

const line = /^\s*(\d*)\s+([\d.]*)\s*$/u;

export const stepsIn = (text: string): ReadonlyArray<Step> =>
  Array.flatMap(String.split(text, "\n"), (written) =>
    Option.match(String.match(line)(written), {
      onNone: () => [],
      onSome: ([, from = "", percent = ""]) => [
        { from: from === "" ? null : globalThis.Number(from), rate: Option.getOrNull(Rate.parse(percent)) },
      ],
    }),
  );

export const textOf = (steps: ReadonlyArray<Step>): string =>
  pipe(
    steps,
    Array.map(({ from, rate }) => `${from ?? ""} ${rate === null ? "" : Rate.format(Rate.Rate.make(rate))}`),
    Array.join("\n"),
  );
