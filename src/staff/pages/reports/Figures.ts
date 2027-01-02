/** What the rows of a report add up to, and what is drawn of them. */
import { Array, Equal, Number, Option, Order, pipe, Record, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { addDays, addMonths, type CalendarDate, isBefore, max, min } from "#domain/CalendarDate";
import type { Currency } from "#domain/Money";
import { type AnyReport, Cell, type ColumnName, isOwn, type ReportName } from "#domain/Reports";
import { type Span, usualSpans } from "#domain/Spans";
import type { Described } from "#localization/Reports";

export type Row = ReadonlyArray<Cell>;

/** Another report about the same matter, of which the first rows or the picture stand below. */
export interface Supplement {
  readonly name: ReportName;
  readonly look: "picture" | "table";
}

interface Shape {
  /** Whether the sums, and what is drawn, say all that there is to say of a single month, or of a report without months. */
  readonly isSummed?: boolean;
  /** The columns that are drawn, and by what. */
  readonly picture?: { readonly by: ColumnName; readonly values: ReadonlyArray<ColumnName> };
  /** What stands below, some of it side by side. */
  readonly more?: ReadonlyArray<ReadonlyArray<Supplement>>;
}

const listed = (name: ReportName): Supplement => ({ name, look: "table" });
const drawn = (name: ReportName): Supplement => ({ name, look: "picture" });

const shapes: Readonly<Partial<Record<ReportName, Shape>>> = {
  income: {
    isSummed: true,
    picture: { by: "month", values: ["net"] },
    more: [[listed("payments")], [listed("gateways")]],
  },
  gateways: {
    picture: { by: "gateway", values: ["net"] },
  },
  products: {
    picture: { by: "product", values: ["invoiced"] },
  },
  recurring: {
    picture: { by: "product", values: ["monthly"] },
    more: [[drawn("recurring_months")], [listed("recurring_changes")], [listed("recurring_planned")]],
  },
  recurring_months: {
    picture: { by: "month", values: ["monthly"] },
  },
  forecast: {
    picture: { by: "month", values: ["expected"] },
    more: [[listed("renewals_received")], [listed("recurring_planned")]],
  },
  renewals_received: {
    picture: { by: "month", values: ["expected", "received"] },
  },
  year_on_year: {
    picture: { by: "month", values: ["net", "netYearBefore"] },
  },
  taxes: {
    picture: { by: "month", values: ["charged"] },
    more: [[listed("tax_by_country")], [listed("reverse_charge")], [listed("tax_documents")]],
  },
  tax_by_country: {
    picture: { by: "country", values: ["charged"] },
  },
  reverse_charge: {
    picture: { by: "country", values: ["base"] },
  },
  aging: {
    isSummed: true,
    picture: { by: "age", values: ["outstanding"] },
    more: [[listed("debtors")], [listed("unpaid_invoices")], [drawn("overdue_months")]],
  },
  overdue_months: {
    picture: { by: "month", values: ["overdue"] },
  },
  customers: {
    isSummed: true,
    picture: { by: "month", values: ["newCustomers", "orders"] },
    more: [[drawn("origins"), drawn("countries")]],
  },
  countries: {
    picture: { by: "country", values: ["customers"] },
  },
  origins: {
    picture: { by: "origin", values: ["customers"] },
  },
  top_customers: {
    picture: { by: "customer", values: ["net"] },
  },
  credit: {
    more: [[listed("credit_given")]],
  },
  promotions: {
    picture: { by: "code", values: ["orders"] },
  },
  leaving: {
    more: [[listed("expiring")], [drawn("churn"), drawn("causes")]],
  },
  causes: {
    picture: { by: "cause", values: ["items"] },
  },
  churn: {
    picture: { by: "month", values: ["ended"] },
  },
  servers: {
    picture: { by: "server", values: ["income"] },
    more: [[listed("server_products")]],
  },
  server_products: {
    picture: { by: "product", values: ["income"] },
  },
  support: {
    more: [[drawn("reply_days"), drawn("tags")], [listed("answers"), listed("scores")], [listed("low_scores")]],
  },
  reply_days: {
    picture: { by: "weekday", values: ["firstReplyHours"] },
  },
  tags: {
    picture: { by: "tag", values: ["tickets"] },
  },
  scores: {
    picture: { by: "administrator", values: ["opinions"] },
  },
  turned_away: {
    more: [[drawn("turned_away_countries")], [listed("turned_away_networks")]],
  },
  turned_away_countries: {
    picture: { by: "country", values: ["attempts"] },
  },
  project_time: {
    picture: { by: "administrator", values: ["hours"] },
  },
  project_money: {
    picture: { by: "project", values: ["paid"] },
  },
};

/** A report as a page shows it. */
export interface Look extends Described {
  readonly name: AnyReport;
  readonly isSummed: boolean;
  readonly more: NonNullable<Shape["more"]>;
}

/** How a report looks. A plugin says what is drawn of its own. */
export const lookOf = (name: AnyReport, described: Described): Look => {
  const { isSummed = false, more = [], picture = described.picture } = isOwn(name) ? (shapes[name] ?? {}) : {};
  return { ...described, name, isSummed, more, picture };
};

/** The months that are drawn of a report about fewer of them: a year of which they are a part, up to now if they are in it. */
export const courseOf = (
  { columns, picture, span }: Look,
  { from, until }: Span,
  today: CalendarDate,
): Span | undefined => {
  const isShort = isBefore(addMonths(until, -3, 1), from);
  const isByMonth = Array.some(columns, ({ kind, name }) => name === picture?.by && kind === "Month");
  if (span === null || !isByMonth || !isShort) return undefined;
  const isRecent = !isBefore(from, usualSpans(today).twelve_months.from);
  return usualSpans(isRecent ? max(today, until) : until).twelve_months;
};

/** All days of a month, or those of it that have come. */
export const monthFrom = (first: CalendarDate, today: CalendarDate): Span => {
  const last = addDays(addMonths(first, 1, 1), -1);
  return { from: first, until: isBefore(today, first) ? last : min(last, today) };
};

const cellOf = ({ columns }: Look, row: Row, column: string): Option.Option<Cell> =>
  Option.flatMap(
    Array.findFirstIndex(columns, ({ name }) => name === column),
    (index) => Array.get(row, index),
  );

const monthIn = (cell: Cell): string => (cell._tag === "Month" ? cell.value : "");

/** A figure. Amounts in different currencies are never added up. */
export interface Figure {
  readonly currency: Currency | null;
  /** In the smallest unit of the currency. Hours are in hundredths at the most. */
  readonly value: number;
}

const codeOf = (currency: Currency | null): string => currency?.code ?? "";

const figureOf = (cell: Cell): Option.Option<Figure> =>
  Cell.isAnyOf(["Count", "Decimal"])(cell)
    ? Option.some({ currency: null, value: cell.value })
    : Cell.guards.Money(cell)
      ? Option.some({ currency: cell.value.currency, value: cell.value.amount })
      : Option.none();

/** A figure as a cell of the report, so that it is written like those. */
export const asCell = ({ currency, value }: Figure): Cell =>
  currency === null
    ? { _tag: "Decimal", value: Number.round(value, 2) }
    : { _tag: "Money", value: { amount: Amount.Amount.make(value), currency } };

/** The sum of a column, one for each currency. */
export const sumsOf = (report: Look, rows: ReadonlyArray<Row>, column: string): ReadonlyArray<Figure> =>
  pipe(
    Array.map(rows, (row) => Option.flatMap(cellOf(report, row, column), figureOf)),
    Array.getSomes,
    Array.groupBy(({ currency }) => codeOf(currency)),
    Record.values,
    Array.map((figures) => ({
      currency: figures[0].currency,
      value: Number.sumAll(Array.map(figures, Struct.get("value"))),
    })),
  );

/** Whether the sums and the pictures say all that the table does. If there are several months, each has more to say. */
export const isSaidBefore = (report: Look, rows: ReadonlyArray<Row>): boolean =>
  report.isSummed &&
  rows.length > 0 &&
  Array.dedupe(Array.getSomes(Array.map(rows, (row) => Option.map(cellOf(report, row, "month"), monthIn)))).length < 2;

export interface Picture {
  readonly currency: Currency | null;
  readonly categories: ReadonlyArray<Cell>;
  /** One value for each category, in whole units. */
  readonly series: ReadonlyArray<{ readonly column: string; readonly values: ReadonlyArray<number> }>;
  /** Whether only the largest are in it. */
  readonly isCut: boolean;
}

/** More bars than this say less than the table. */
export const mostBars = 10;

/** Time and age go in their own order. */
const ordered: ReadonlyArray<Cell["_tag"]> = ["Month", "Weekday", "Age"];

/** What is drawn of a report, one picture for each currency. */
export const picturesOf = (report: Look, rows: ReadonlyArray<Row>): ReadonlyArray<Picture> => {
  const { picture } = report;
  if (picture === null) return [];
  const { by, values } = picture;
  const known = pipe(
    rows,
    Array.map((row) =>
      Option.all({
        category: Option.filter(cellOf(report, row, by), ({ _tag }) => _tag !== "Nothing"),
        figures: Option.all(Array.map(values, (column) => Option.flatMap(cellOf(report, row, column), figureOf))),
      }),
    ),
    Array.getSomes,
  );
  return pipe(
    known,
    Array.groupBy(({ figures }) => codeOf(figures[0]?.currency ?? null)),
    Record.values,
    Array.map((ofCurrency): Picture => {
      const currency = ofCurrency[0].figures[0]?.currency ?? null;
      const unit = 10 ** (currency?.decimals ?? 0);
      // A month has a row for each tax, and a product one for each kind.
      const bars = pipe(
        Array.map(ofCurrency, Struct.get("category")),
        Array.dedupeWith((one, other) => Equal.equals(one, other)),
        Array.map((category) => {
          const same = Array.filter(ofCurrency, (each) => Equal.equals(each.category, category));
          return {
            category,
            heights: Array.map(
              values,
              (_, index) => Number.sumAll(Array.map(same, ({ figures }) => figures[index]?.value ?? 0)) / unit,
            ),
          };
        }),
      );
      const isOrdered = Array.some(bars, ({ category }) => Array.contains(ordered, category._tag));
      const shown = isOrdered
        ? bars
        : Array.take(
            Array.sort(
              bars,
              Order.mapInput(Order.flip(Order.Number), ({ heights }: (typeof bars)[number]) => heights[0] ?? 0),
            ),
            mostBars,
          );
      return {
        currency,
        isCut: shown.length < bars.length,
        categories: Array.map(shown, Struct.get("category")),
        series: Array.map(values, (column, index) => ({
          column,
          values: Array.map(shown, ({ heights }) => heights[index] ?? 0),
        })),
      };
    }),
  );
};

/** Whether there is a bar in a picture. A currency can have been used once, and not since. */
export const hasBars = ({ series }: Picture): boolean =>
  Array.some(series, (each) => Array.some(each.values, (value) => value !== 0));

/** Whether a picture says more than the sums above it. One bar alone does not, nor does nothing at all. */
export const isTelling = (picture: Picture): boolean => picture.categories.length > 1 && hasBars(picture);

/** Whether the bars stand side by side, as time goes on. Names need more room, and are below each other. */
export const isUpright = ({ categories }: Picture): boolean => Array.some(categories, ({ _tag }) => _tag === "Month");
