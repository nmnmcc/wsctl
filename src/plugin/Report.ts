/**
 * Reports about the business, which stand beside those of wsctl: as a table
 * with sums and a picture, as a file, in what goes out regularly, in the API,
 * and each with a permission of its own. A report is made with `make`: its
 * columns with what is in them, and its rows.
 *
 * @since 0.1.0
 */
import type { Stream } from "effect";

import type { Cell, CellKind } from "#domain/Reports";
import type { SpanName } from "#domain/Spans";
import type { Database, Failure } from "#server/database/Database";

import type { Asked, ReportKind } from "./Kinds.ts";

export type { Asked } from "./Kinds.ts";
export { Cell, CellKind } from "#domain/Reports";
export { SpanName } from "#domain/Spans";

/** Kinds that are added up and drawn. */
type Addable = "Count" | "Decimal" | "Money";

type Numbers<Columns> = {
  readonly [Name in keyof Columns]: Columns[Name] extends Addable ? Name : never;
}[keyof Columns];

/**
 * A row: a value for each column of the kind that the column has, or null
 * where nothing is known.
 *
 * @since 0.1.0
 */
export type Row<Columns extends Readonly<Record<string, CellKind>>> = {
  readonly [Name in keyof Columns]:
    | Extract<Cell, { readonly _tag: Columns[Name]; readonly value: unknown }>["value"]
    | null;
};

/**
 * Makes a report. `span` names the days that it is about unless somebody asks
 * for others, and is null if it is about the present. `totals` are the columns
 * that are added up, amounts for each currency, and `picture` draws some
 * columns `by` another. `rows` reads them from the database, one after the
 * other, so that a long report is never in memory as a whole.
 *
 * Amounts say their currency themselves on a page. A file has it only in a
 * column of its own, which is named `currency` and stands in the file alone.
 *
 * **Example** (How many customers have which status)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Report, Tables } from "@nmnmcc/wsctl/plugin"
 * import { count } from "drizzle-orm"
 * import { Stream } from "effect"
 *
 * const { customers } = Tables.records
 *
 * const standing = Report.make({
 *   span: null,
 *   columns: { status: "CustomerStatus", customers: "Count" },
 *   totals: ["customers"],
 *   picture: { by: "status", values: ["customers"] },
 *   rows: () =>
 *     Stream.fromIterableEffect(
 *       Tables.Database.use(({ read }) =>
 *         read
 *           .select({ status: customers.status, customers: count() })
 *           .from(customers)
 *           .groupBy(customers.status)
 *           .orderBy(customers.status)
 *       )
 *     )
 * })
 *
 * deepStrictEqual(standing.totals, ["customers"])
 * ```
 *
 * @since 0.1.0
 */
export const make = <const Columns extends Readonly<Record<string, CellKind>>>({
  picture,
  totals = [],
  ...report
}: {
  readonly span: SpanName | null;
  readonly columns: Columns;
  readonly totals?: ReadonlyArray<Numbers<Columns> & string>;
  readonly picture?: { readonly by: keyof Columns & string; readonly values: ReadonlyArray<Numbers<Columns> & string> };
  readonly rows: (asked: Asked) => Stream.Stream<Row<Columns>, Failure, Database>;
}): ReportKind & { readonly columns: Columns } => ({ ...report, totals, picture: picture ?? null });
