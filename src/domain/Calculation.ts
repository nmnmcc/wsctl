/** How the amounts of an invoice come about: what each line pays for, day by day of its cycle where it is a part of one. */
import { Array, Schema } from "effect";

import type { InvoiceLine, LinePart } from "./Invoices.ts";

/** A line, or one of the parts that add up to it. */
export interface Calculated
  extends Pick<InvoiceLine, "period" | "taxable">, Pick<LinePart, "amount" | "name" | "price"> {
  readonly key: string;
  /** Nothing if it is for no part of a cycle. */
  readonly days: Pick<LinePart, "days" | "of"> | null;
}

/** A line as a sum of days, or as it is if it costs what one cycle does. */
const partsOf = ({ amount, description, id, parts, period, taxable }: InvoiceLine): ReadonlyArray<Calculated> => {
  const line = { taxable, period };
  return Array.isReadonlyArrayNonEmpty(parts)
    ? Array.map(parts, ({ days, name, of, ...part }, index) => ({
        ...line,
        ...part,
        key: `${id} ${index}`,
        name,
        days: of === 1 ? null : { days, of },
      }))
    : [{ ...line, key: id, name: description, price: amount, days: null, amount }];
};

export const calculated: (lines: ReadonlyArray<InvoiceLine>) => ReadonlyArray<Calculated> = Array.flatMap(partsOf);

/** The columns of the same as a file. */
export const CalculationColumn = Schema.Literals([
  "contents",
  "periodStart",
  "periodEnd",
  "price",
  "days",
  "periodDays",
  "rate",
  "amount",
]);
export type CalculationColumn = typeof CalculationColumn.Type;
