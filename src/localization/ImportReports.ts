/** What a report of an import says of a record, in the words of a language. The pages and the command line say the same. */
import { Match, Option, Record } from "effect";

import type { ImportFault, ImportRemark } from "#domain/Imports";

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
