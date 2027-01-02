/** What a report of an import says of a record, in the words of a language. The pages and the command line say the same. */
import { Array, Match, Option, pipe, Record, Struct } from "effect";

import {
  choiceIn,
  type ImportFault,
  type ImportFile,
  type ImportProblem,
  type ImportRemark,
  type ImportWords,
} from "#domain/Imports";

import type { imports } from "./catalogs/en/staff/imports.ts";
import type { StaffTexts } from "./catalogs/en/staff/index.ts";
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

/** What the words of the files are called on the pages. */
const wordsIn = (
  { vocabulary }: Pick<SharedMessages, "vocabulary">,
  { catalog, setup, support }: Pick<StaffTexts, "catalog" | "setup" | "support">,
): ImportWords => {
  const { kinds: fieldKinds } = setup.customFields;
  const { kinds: promotionKinds } = catalog.promotions;
  const { readers } = vocabulary;
  return {
    statuses: { meaning: vocabulary.ticketMeaning },
    products: {
      kind: vocabulary.productKind,
      status: catalog.status,
      paid: vocabulary.payType,
      quantities: vocabulary.quantities,
    },
    options: { kind: vocabulary.optionKind },
    prices: { cycle: vocabulary.cycle },
    fields: {
      kind: {
        line: fieldKinds.Line,
        lines: fieldKinds.Lines,
        link: fieldKinds.Link,
        password: fieldKinds.Password,
        choice: fieldKinds.Choice,
        tick: fieldKinds.Tick,
        country: fieldKinds.Country,
      },
    },
    extensions: { label: vocabulary.extensionLabel },
    promotions: {
      kind: {
        percent: promotionKinds.Percent,
        amount: promotionKinds.Fixed,
        price: promotionKinds.Override,
        setup: promotionKinds.FreeSetup,
      },
    },
    categories: { readers },
    articles: { readers },
    downloads: { readers },
    customers: { status: vocabulary.customerStatus },
    services: { status: vocabulary.serviceStatus, cycle: vocabulary.cycle },
    domains: { status: vocabulary.domainStatus },
    invoices: { status: vocabulary.invoiceStatus },
    quotes: { stage: vocabulary.quoteStage },
    tickets: { priority: vocabulary.priority },
    messages: { author: support.ticket },
  };
};

/** One of the few words that a column can have, as the pages say it. All columns that answer a question say yes or no. */
export const importWordText = (
  file: ImportFile,
  column: string,
  word: string,
  messages: Pick<SharedMessages, "common" | "vocabulary">,
  texts: Pick<StaffTexts, "catalog" | "setup" | "support">,
): string => {
  const { no, yes } = messages.common;
  const answers: Readonly<Record<string, string>> = { no, yes };
  return pipe(
    Record.get<string, Readonly<Record<string, Readonly<Record<string, string>>>>>(wordsIn(messages, texts), file),
    Option.flatMap(Record.get(column)),
    Option.getOrElse(() => answers),
    Record.get(word),
    Option.getOrElse(() => word),
  );
};
