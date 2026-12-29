/** For how long a link to pay with is good. */
import { Array, Option, Schema } from "effect";

import { addDays } from "#domain/CalendarDate";
import { LinkDays } from "#domain/PaymentLinks";

import type * as Fields from "../Fields.ts";
import type * as Form from "../Form.ts";
import type { Wording } from "../Words.ts";

/** A choice in a form is a text. */
export const WrittenDays = Schema.FiniteFromString.pipe(Schema.decodeTo(LinkDays));

export const LinkDaysField = <M, Whole extends object>(
  { format, today }: Wording,
  { lasting, until }: { readonly lasting: string; readonly until: (day: string) => string },
  fields: Fields.Fields<M, Whole>,
  cell: Form.Cell<string, Whole>,
) => {
  const days = Array.findFirst(LinkDays.literals, (value) => `${value}` === cell.value);
  return fields.select(cell, {
    label: lasting,
    ...Option.match(days, {
      onNone: () => ({}),
      onSome: (value) => ({ hint: until(format.day(addDays(today, value))) }),
    }),
    options: Array.map(LinkDays.literals, (value) => ({ value: `${value}`, label: format.days(value) })),
  });
};
