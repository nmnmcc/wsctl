/** The rows of a report as a table, and as pictures. */
import { Array, Option, pipe, String } from "effect";
import type { Html } from "effect/ui/html";

import { Bars, Columns } from "#components/Chart";
import { type Column, Table } from "#components/Table";
import type { Wording } from "#components/Words";
import { addMonths, type CalendarDate } from "#domain/CalendarDate";
import { Cell, mostRows } from "#domain/Reports";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { cellText } from "#localization/Cells";
import { labelOf } from "#localization/Reports";

import { pageOf, type Reader } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { asCell, isUpright, type Look, mostBars, type Picture, type Row } from "./Figures.ts";

export interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
  readonly visit: Reader;
}

/** What a cell says. A dash stands where nothing is known, as an empty place would look like a mistake. */
export const writtenIn =
  ({ texts, words }: Pick<Reads, "texts" | "words">) =>
  (cell: Cell): string =>
    cell._tag === "Nothing"
      ? "–"
      : cellText(cell, { ...words, messages: { ...words.messages, report: texts.report } }, words.naming.modules);

/** The same, and a record leads to its page. */
const shownIn =
  <M>(h: Html.H<M>, reads: Reads) =>
  (cell: Cell) => {
    const text = writtenIn(reads)(cell);
    // What is closed to a network, and who has signed in from there, is on the page of the blocks.
    if (cell._tag === "Network" && reads.visit.sees("Blocks")) {
      return h.a.attr("href", StaffRoute.Blocks.href({ search: { address: text } })).children(text);
    }
    if (cell._tag !== "Record") return text;
    // Only an erased account has no name.
    if (text === "") return h.span.class("faint").children(reads.words.messages.common.erased);
    const page = cell.value.about === null ? null : pageOf(cell.value.about);
    return page !== null && reads.visit.sees(page.tag) ? h.a.attr("href", page.href).children(text) : text;
  };

/** Kinds of cells that are numbers. */
const numeric: ReadonlyArray<string> = ["Count", "Decimal", "Money", "Rate"];

interface Numbered {
  readonly cells: Row;
  readonly index: number;
}

const currenciesOf = (rows: ReadonlyArray<Row>) =>
  pipe(
    Array.flatten(rows),
    Array.filter(Cell.guards.Money),
    Array.map(({ value }) => value.currency.code),
    Array.dedupe,
  );

/** Rows of cells under the names of their columns. What is empty says so. */
export const CellTable = <M>(
  h: Html.H<M>,
  reads: Reads,
  {
    columns,
    empty,
    moved,
    rows,
  }: {
    readonly columns: ReadonlyArray<keyof StaffTexts["report"]["column"]>;
    readonly rows: ReadonlyArray<Row>;
    readonly empty: string;
    /** What the rows are, as they can be wider than the page. */
    readonly moved: string;
  },
) => {
  const shown = shownIn(h, reads);
  const isNumber = (index: number) =>
    Array.some(rows, (cells) => {
      const cell = cells[index];
      return cell !== undefined && Array.contains(numeric, cell._tag);
    });
  const lines: ReadonlyArray<Numbered> = Array.map(rows, (cells, index) => ({ cells, index }));
  return Table(h, reads.words, {
    rows: lines,
    key: ({ index }) => `${index}`,
    moved,
    empty: { text: empty, add: null },
    columns: Array.map(columns, (column, index): Column<Numbered, ReturnType<typeof shown>> => ({
      name: reads.texts.report.column[column],
      isNumber: isNumber(index),
      cell: ({ cells }) => Option.match(Array.get(cells, index), { onNone: () => "", onSome: shown }),
    })),
  });
};

/** The table of a report. Each amount has its currency, which only the file has in a column of its own. */
export const ReportTable = <M>(
  h: Html.H<M>,
  reads: Reads,
  { columns, title }: Look,
  { isComplete, rows }: { readonly rows: ReadonlyArray<Row>; readonly isComplete: boolean },
) => {
  const { texts, words } = reads;
  const { report, reports: own } = texts;
  const shown = shownIn(h, reads);
  const lines: ReadonlyArray<Numbered> = Array.map(rows, (cells, index) => ({ cells, index }));
  const notes = Array.filter(
    [
      isComplete ? "" : own.incomplete(words.format.number(mostRows)),
      currenciesOf(rows).length > 1 ? report.perCurrency : "",
    ],
    String.isNonEmpty,
  );
  const table = Table(h, words, {
    rows: lines,
    key: ({ index }) => `${index}`,
    empty: { text: own.empty, add: null },
    // So many figures are compared side by side, also where there is no room for all of them at once.
    ...(columns.length > 7 ? { moved: title } : {}),
    columns: pipe(
      Array.map(columns, ({ kind, label, name: column }, index) => ({ column, kind, label, index })),
      Array.filter(
        ({ column, index }) =>
          column !== "currency" &&
          // Where all is in one currency nothing was converted.
          (column !== "converted" || Array.some(rows, (cells) => cells[index]?._tag === "Money")),
      ),
      Array.map(({ index, kind, label }): Column<Numbered, ReturnType<typeof shown>> => ({
        name: label,
        isNumber: Array.contains(numeric, kind),
        cell: ({ cells }) => Option.match(Array.get(cells, index), { onNone: () => "", onSome: shown }),
      })),
    ),
  });
  return notes.length === 0
    ? table
    : h.div
        .class("stack")
        .children(table, ...Array.map(notes, (note) => h.p.key(note).class("faint small").children(note)));
};

/** What is drawn of a report. Each column has a picture of its own, so that no legend has to say which bar is which. */
export const Drawing = <M>(
  h: Html.H<M>,
  reads: Reads,
  look: Look,
  picture: Picture,
  {
    hot,
    leadsTo,
  }: {
    /** The month of this day stands out: the one that is told about, or that grows from day to day. */
    readonly hot: CalendarDate;
    /** The address of the report about a month. */
    readonly leadsTo: (month: CalendarDate) => string;
  },
) => {
  const { reports: own } = reads.texts;
  const { format } = reads.words;
  const written = writtenIn(reads);
  const { categories, currency, isCut, series } = picture;
  const inUnits = (value: number) =>
    written(asCell({ currency, value: currency === null ? value : Math.round(value * 10 ** currency.decimals) }));
  return h.section.class("stack").children(
    ...Array.map(series, ({ column, values }) => {
      const label = labelOf(look, column);
      const title = currency === null ? label : own.chart.inCurrency(label, currency.code);
      return (isUpright(picture) ? Columns : Bars)(
        h,
        reads.words,
        title,
        Array.map(Array.zip(categories, values), ([category, value]) => ({
          value,
          written: inUnits(value),
          ...(category._tag === "Month"
            ? {
                label: format.monthAndYear(category.value),
                href: leadsTo(category.value),
                isHot: category.value === addMonths(hot, 0, 1),
              }
            : { label: written(category) }),
        })),
      ).key(column);
    }),
    isCut && h.p.class("faint small").children(own.chart.largest(format.number(mostBars))),
  );
};
