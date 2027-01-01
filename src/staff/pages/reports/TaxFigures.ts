/** What was charged in a period of a tax return, by country and rate, and how far the period is. */
import { Array, pipe, Record, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { Mood } from "#components/Show";
import { Table } from "#components/Table";
import * as Amount from "#domain/Amount";
import type { TaxFigure, TaxPeriodState } from "#domain/TaxReturns";
import { resolve } from "#domain/Translated";

import { queries } from "../../Client.ts";
import type { Reads } from "./ReportTable.ts";

export class ListTaxReturns extends UiHttpApi.QueryService<ListTaxReturns>()("staff/ListTaxReturns", {
  ...queries,
  group: "reports",
  endpoint: "taxReturns",
}) {}

export const moods = {
  running: "quiet",
  due: "warn",
  overdue: "bad",
  filed: "good",
  changed: "warn",
} as const satisfies Record<TaxPeriodState, Mood>;

/** What some figures add up to, for each currency. */
export const sumOf = (
  { words: { format } }: Pick<Reads, "words">,
  figures: ReadonlyArray<TaxFigure>,
  what: "base" | "charged",
): string =>
  pipe(
    Array.map(figures, Struct.get(what)),
    Array.groupBy(({ currency }) => currency.code),
    Record.values,
    Array.map((some) =>
      format.money({ ...Array.headNonEmpty(some), amount: Amount.sumAll(Array.map(some, Struct.get("amount"))) }),
    ),
    format.list,
  );

export const TaxFigures = <M>(
  h: Html.H<M>,
  { texts, words }: Pick<Reads, "texts" | "words">,
  figures: ReadonlyArray<TaxFigure>,
) => {
  const { format } = words;
  const { column } = texts.report;
  return Table(h, words, {
    rows: figures,
    key: ({ base, country, rate, tax }) =>
      Array.join([country ?? "", `${rate}`, base.currency.code, resolve(tax, [])], " "),
    empty: { text: texts.reports.empty, add: null },
    columns: [
      { name: column.country, cell: ({ country }) => (country === null ? "–" : format.country(country)) },
      { name: column.tax, cell: ({ tax }) => resolve(tax, [words.language]) },
      { name: column.rate, isNumber: true, cell: ({ rate }) => (rate === null ? "–" : format.rate(rate)) },
      { name: texts.reports.returns.documents, isNumber: true, cell: ({ documents }) => format.number(documents) },
      { name: column.base, isNumber: true, cell: ({ base }) => format.money(base) },
      { name: column.charged, isNumber: true, cell: ({ charged }) => format.money(charged) },
    ],
  });
};
