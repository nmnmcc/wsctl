/** Reports that plugins bring, as whoever may see them finds them beside those of wsctl. */
import { Schema } from "effect";

import { Words } from "./Modules.ts";
import { CellKind, PluginReportName } from "./Reports.ts";
import { SpanName } from "./Spans.ts";

export const PluginReport = Schema.Struct({
  name: PluginReportName,
  title: Words,
  about: Words,
  /** The days that it is about unless somebody asks for others. Null if it is about the present. */
  span: Schema.NullOr(SpanName),
  /** In the order of the cells of a row. */
  columns: Schema.Array(Schema.Struct({ name: Schema.String, label: Words, kind: CellKind })),
  /** The columns that are added up. */
  totals: Schema.Array(Schema.String),
  /** What is drawn of it: bars for the values of some columns, each named by another one. */
  picture: Schema.NullOr(Schema.Struct({ by: Schema.String, values: Schema.Array(Schema.String) })),
});
export type PluginReport = typeof PluginReport.Type;
