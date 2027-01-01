/** Makes the files and the plan of an import out of what a reader has brought from another system. */
import { Array, Effect, Option, Record, Result, String } from "effect";

import { columnsOf, ImportFile } from "#domain/Imports";

import type { Taken } from "../modules/Importer.ts";
import { fileOf } from "./Reading.ts";

const marks: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#34;": '"',
  "&#39;": "'",
  "&#039;": "'",
  "&apos;": "'",
  "&amp;": "&",
};
const mark = new RegExp(Array.join(Record.keys(marks), "|"), "g");

/** A text in which every such sign is written as HTML wants it was written as HTML. Any other is what it says. */
const isMarked = (written: string): boolean =>
  !/[<>"]/.test(written) &&
  Option.isSome(String.search(mark)(written)) &&
  !String.includes("&")(String.replaceAll(mark, "")(written));

const unmarked = (written: string): string =>
  // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Effect's own does not ask a function.
  isMarked(written) ? written.replace(mark, (sign) => marks[sign] ?? sign) : written;

/**
 * The files with their plan, and what somebody has to know of besides. `marked` counts the texts that were written as HTML,
 * such as `R&amp;D`, and are plain ones in the files. A column that no import knows is written all the same, so that the
 * trial names it.
 */
export const filesOf = Effect.fnUntraced(function* ({ enclosures = [], lines, plan, told }: Taken) {
  const own = Array.filterMap(ImportFile.literals, (file) => {
    const rows: ReadonlyArray<Readonly<Record<string, string>>> = lines[file] ?? [];
    return Array.isReadonlyArrayNonEmpty(rows) ? Result.succeed({ file, rows }) : Result.failVoid;
  });
  const files = yield* Effect.forEach(own, ({ file, rows }) => {
    const strange = Array.difference(Array.dedupe(Array.flatMap(rows, Record.keys)), columnsOf(file));
    return Effect.map(
      fileOf(file, Array.map(rows, Record.map(unmarked)), ...strange),
      (bytes) => [file, bytes] as const,
    );
  });
  const texts = Array.flatMap(own, ({ rows }) => Array.flatMap(rows, Record.values));
  return {
    files: Record.fromEntries(files),
    enclosures,
    plan,
    told: { ...told, marked: Array.filter(texts, isMarked).length },
  };
});
