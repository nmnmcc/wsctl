/** Files of another system as tests write them, and what an import says of them. */
import { Array, Record, Schema, String, Struct } from "effect";

import { type ImportFault, ImportFile, type ImportMode, ImportPlan, type ImportReport } from "#domain/Imports";
import * as Imports from "#server/Imports";

export type Lines = ReadonlyArray<Readonly<Record<string, string>>>;
export type Records = Readonly<Partial<Record<ImportFile, Lines>>>;

export const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const quoted = (cell: string): string => `"${String.replaceAll('"', '""')(cell)}"`;

/** Writes a file as another system or a spreadsheet would. */
export const sheetOf = (lines: Lines): Uint8Array => {
  const columns = Array.dedupe(Array.flatMap(lines, Struct.keys));
  const rows = Array.map(lines, (line) => Array.map(columns, (column) => line[column] ?? ""));
  return bytes(
    Array.join(
      Array.map([columns, ...rows], (row) => Array.join(Array.map(row, quoted), ",")),
      "\r\n",
    ),
  );
};

export const written = (records: Records): Imports.Files =>
  Record.fromEntries(
    Array.flatMap(ImportFile.literals, (file) => {
      const lines = records[file];
      return lines === undefined ? [] : [[file, sheetOf(lines)] as const];
    }),
  );

// oxlint-disable-next-line effecttsgo/schema-sync -- What tests write here is a plan.
export const planOf = Schema.decodeSync(ImportPlan);
export const plan = (values: Partial<typeof ImportPlan.Encoded> = {}) => planOf({ source: "old", ...values });

export const inEarnest: ImportMode = { isTrial: false, isPartial: false };
export const trial: ImportMode = { isTrial: true, isPartial: false };
export const partly: ImportMode = { isTrial: false, isPartial: true };

export const run = (records: Records, mode = inEarnest, values: Partial<typeof ImportPlan.Encoded> = {}) =>
  Imports.perform(written(records), plan(values), mode);

/** What became of each record, by its kind and its ID there. */
export const outcomes = ({ entries }: ImportReport) =>
  Record.fromEntries(Array.map(entries, ({ id, kind, outcome }) => [`${kind} ${id}`, outcome] as const));

/** What is wrong, with where it is. */
export const problems = ({ entries, faults }: ImportReport) =>
  Array.map(
    [...faults, ...Array.flatMap(entries, ({ problems: all }) => all)],
    ({ column, fault, file, line }): readonly [string, ImportFault["_tag"]] => [
      `${file}:${line} ${column ?? ""}`,
      fault._tag,
    ],
  );
