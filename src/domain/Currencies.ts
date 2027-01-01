/** The currencies on offer, as staff edit them. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { ProductId } from "./Ids.ts";
import { ModuleName } from "./Modules.ts";
import { Currency, Money } from "./Money.ts";
import { PaidCycle } from "./Prices.ts";
import { CurrencyCode } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";

/** What is changed of a currency on offer. */
export const CurrencyEdit = Schema.Struct({
  /** They stay as they are once there are amounts in it. */
  decimals: Currency.fields.decimals,
  /** What one unit of the default currency is worth in it. That of the default currency is 1, whatever is given. */
  rate: Schema.Finite.check(Schema.isGreaterThan(0)),
});
export type CurrencyEdit = typeof CurrencyEdit.Type;

export const CurrencyInput = Schema.Struct({ code: CurrencyCode, ...CurrencyEdit.fields });
export type CurrencyInput = typeof CurrencyInput.Type;

export const CurrencyView = Schema.Struct({
  ...CurrencyInput.fields,
  /** Whether it is the one in which the operator thinks. */
  isDefault: Schema.Boolean,
});
export type CurrencyView = typeof CurrencyView.Type;

/** The most products of which it is told what they would cost by other rates. */
export const mostRepriced = 20;

/** A rate as somebody has published it. */
export const PublishedRate = Schema.Struct({
  /** What one unit of the default currency is worth in the other. */
  rate: Schema.Finite,
  day: CalendarDate,
  /** The source of a plugin that has published it. Null if it was the European Central Bank. */
  by: Schema.NullOr(ModuleName),
});
export type PublishedRate = typeof PublishedRate.Type;

/** What the currencies are worth, now and by the rates that were published last. */
export const ExchangeView = Schema.Struct({
  currencies: Schema.Array(
    Schema.Struct({
      ...CurrencyView.fields,
      /** How many accounts pay in it. */
      customers: Schema.Int,
      /** The rate that was published for it last. Null for the default one, and where nobody has one or was asked yet. */
      published: Schema.NullOr(PublishedRate),
    }),
  ),
  /** The codes of all others that there are, any of which can be added. */
  others: Schema.Array(CurrencyCode),
  /**
   * Products that would cost something else by the published rates, in the shortest cycle in which they are sold. There
   * are none unless prices follow the rates. Services that run keep what was agreed.
   */
  prices: Schema.Array(
    Schema.Struct({
      productId: ProductId,
      name: TranslatedLine,
      cycle: PaidCycle,
      changes: Schema.Array(Schema.Struct({ now: Money, next: Money })),
    }),
  ),
  /** How many such products there are in all. */
  repriced: Schema.Int,
});
export type ExchangeView = typeof ExchangeView.Type;

/** What has amounts in the default currency, beside the settings. */
export const OwnAmountPlace = Schema.Literals([
  "affiliate_terms",
  "customer_groups",
  "hooks",
  "products",
  "servers",
  "tlds",
  "ways",
]);
export type OwnAmountPlace = typeof OwnAmountPlace.Type;

/** How many records of each kind have amounts that are converted when another currency becomes the default one. */
export const OwnAmountCounts = Schema.Array(Schema.Struct({ place: OwnAmountPlace, count: Schema.Int }));
export type OwnAmountCounts = typeof OwnAmountCounts.Type;
