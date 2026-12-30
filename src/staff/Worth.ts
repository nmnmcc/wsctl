/** What amounts in several currencies come to for the operator, with each of them, and the rates by which that is so. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import type { Wording } from "#components/Words";
import type { Money } from "#domain/Money";
import type { CurrencyCode } from "#domain/Text";

/** Each currency has its own total, so that nobody takes the one of all of them for money that is there. */
export const Worth = <M>(
  h: Html.H<M>,
  { format }: Wording,
  {
    each,
    rates,
    worth,
  }: {
    readonly worth: Money;
    readonly each: ReadonlyArray<Money>;
    /** What one unit of the currency of the operator is worth in the others. */
    readonly rates: ReadonlyArray<{ readonly code: CurrencyCode; readonly rate: number }>;
  },
) =>
  Array.isReadonlyArrayEmpty(rates)
    ? format.money(worth)
    : h.span.children(
        format.money(worth),
        h.span.class("field-hint").children(format.list(Array.map(each, format.money))),
        ...Array.map(rates, ({ code, rate }) =>
          h.span
            .key(code)
            .class("field-hint number")
            .children(`1 ${worth.currency.code} = ${format.exchangeRate(rate)} ${code}`),
        ),
      );
