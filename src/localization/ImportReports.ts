/** What a report of an import says of a record, in the words of a language. The pages and the command line say the same. */
import { Array, Match, Option, pipe, Record, Struct } from "effect";

import { choiceIn, type ImportFault, type ImportProblem, type ImportRemark } from "#domain/Imports";

import type { imports } from "./catalogs/en/staff/imports.ts";
import type { Format } from "./Format.ts";
import type { SharedMessages } from "./Messages.ts";

type Texts = Pick<typeof imports, "fault" | "remark" | "written">;

interface Wording {
  readonly format: Format;
  readonly messages: Pick<SharedMessages, "common" | "rule">;
}

export const importFaultText = (
  fault: ImportFault,
  { format, messages: { common, rule: rules } }: Wording,
  texts: Texts,
): string =>
  Match.valueTags(fault, {
    ...texts.fault(format),
    Field: ({ problem, value }) => {
      const says = Match.valueTags(problem, common.problem(format));
      return value === undefined ? says : texts.written(value, says);
    },
    Rule: ({ rule }) => rules[rule],
  });

/**
 * What is wrong, each once with the first line that has it and the number of others that do. Of a word that nobody knows
 * everyone wants to know which, but of many amounts or days that are written otherwise the first one tells enough.
 */
export const gathered = (
  problems: ReadonlyArray<ImportProblem>,
  textOf: (fault: ImportFault) => string,
): ReadonlyArray<ImportProblem & { readonly others: number }> =>
  pipe(
    problems,
    Array.groupBy(({ column, fault, file }) => {
      const isWord = column !== null && Option.isSome(choiceIn(file, column));
      const kind = fault._tag === "Field" && !isWord ? Struct.omit(fault, ["value"]) : fault;
      return `${file} ${column ?? ""} ${textOf(kind)}`;
    }),
    Record.values,
    Array.map((same) =>
      Struct.assign(Array.headNonEmpty(same), {
        others: Array.dedupe(Array.map(same, ({ line }) => line)).length - 1,
      }),
    ),
  );

/** A column in words, with what it is called in the files of wsctl. */
export const importColumnText = (
  column: string,
  { called, columnNames }: Pick<typeof imports, "called" | "columnNames">,
): string =>
  Option.match(Record.get<string, string>(columnNames, column), {
    onNone: () => column,
    onSome: (name) => called(name, column),
  });

export const importRemarkText = (remark: ImportRemark, format: Format, texts: Texts): string =>
  Match.valueTags(remark, texts.remark(format));
