/** What reports and their columns are called: those of wsctl in its catalogs, and those of plugins as these say it. */
import { Array, Option } from "effect";

import type { PluginReport } from "#domain/PluginReports";
import { type AnyReport, type CellKind, type ColumnName, isOwn, type Layout, layoutOf } from "#domain/Reports";

import type { Naming } from "./Cells.ts";
import type { ReportWords } from "./Messages.ts";

/** A report with everything that is said of it. */
export interface Described extends Layout {
  readonly title: string;
  readonly about: string;
  readonly columns: ReadonlyArray<{ readonly name: string; readonly label: string; readonly kind: CellKind }>;
  /** What a plugin has drawn of it. Those of wsctl are drawn as their page has it. */
  readonly picture: PluginReport["picture"];
}

/** The label of a column, or its name if it has none. */
export const labelOf = ({ columns }: Pick<Described, "columns">, column: string): string =>
  Option.match(
    Array.findFirst(columns, ({ name }) => name === column),
    { onNone: () => column, onSome: ({ label }) => label },
  );

/** How reports are described to a reader. One whose plugin is off or gone has its name left and nothing else. */
export const describing =
  (words: ReportWords, brought: ReadonlyArray<PluginReport>, translate: Naming["translate"]) =>
  (name: AnyReport): Described => {
    if (isOwn(name)) {
      const { columns, ...layout } = layoutOf(name);
      const labels: Readonly<Record<ColumnName, string>> = words.column;
      const all: Readonly<Record<string, string>> = labels;
      return {
        ...layout,
        ...words.report[name],
        picture: null,
        columns: Array.map(columns, (column) => ({ ...column, label: all[column.name] ?? column.name })),
      };
    }
    return Option.match(
      Array.findFirst(brought, (report) => report.name === name),
      {
        onNone: () => ({ title: name, about: "", span: null, columns: [], totals: [], picture: null }),
        onSome: ({ about, columns, picture, span, title, totals }) => ({
          title: translate(title),
          about: translate(about),
          span,
          totals,
          picture,
          columns: Array.map(columns, ({ kind, label, name: column }) => ({
            name: column,
            kind,
            label: translate(label),
          })),
        }),
      },
    );
  };
