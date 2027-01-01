/** An amount among the fields of a form that follows from what is filled in there. */
import type { Html } from "effect/ui/html";

import type { Currency, Money } from "#domain/Money";

import { Settled } from "./Settled.ts";
import type { Wording } from "./Words.ts";

export const Reckoned = <M>(
  h: Html.H<M>,
  words: Wording,
  {
    currency,
    money,
    ...named
  }: {
    readonly name: string;
    readonly label: string;
    /** None as long as too little is filled in. */
    readonly money: Money | null;
    readonly currency: Currency;
  },
) =>
  Settled(h, words, {
    ...named,
    value: money === null ? "" : words.format.amount(money),
    unit: currency.code,
  });
