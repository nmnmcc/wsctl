/** Who looks at the store: in which language and currency, with which taxes, and how prices are listed for them. */
import { Array, Effect, Equal, pipe, Predicate, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type * as Cycle from "#domain/Cycle";
import type { Fees } from "#domain/Discount";
import type { CustomerId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import * as Rate from "#domain/Rate";
import type { SearchTexts } from "#domain/SearchTexts";
import { companyCountry } from "#domain/Settings";
import type { ListedTaxes, ListLook, Offer } from "#domain/Store";
import * as Tax from "#domain/Tax";
import type { Taxed } from "#domain/TaxRules";
import type { CountryCode } from "#domain/Text";
import type { Found, Translated } from "#domain/Translated";

import * as Currencies from "./Currencies.ts";
import { Database } from "./database/Database.ts";
import type { Finding } from "./modules/Authority.ts";
import { asked, Office } from "./Operation.ts";
import * as Pricing from "./Pricing.ts";
import * as Taxes from "./Taxes.ts";
import { wordingFor } from "./Wording.ts";

/** Who looks at the store, and how. */
export interface Visitor extends ListLook {
  /** The account that they are signed in to. */
  readonly customerId: CustomerId | null;
  /** What decides the taxes of somebody without one, as far as they have said it. */
  readonly stranger?: Taxed;
  /** Whether they may know of the credit of the account. */
  readonly seesCredit?: boolean;
  /** Whether they still choose what they want, so that nothing has been refused to them yet. */
  readonly isUndecided?: boolean;
  /** What an authority has just said of the number of that one. */
  readonly finding?: Finding | null;
}

/** Whoever looks at prices, and how these are listed for them. */
export interface Viewer extends Pricing.Buyer {
  readonly prices: ListLook["prices"];
  /** Where a visitor is taken to be for the taxes. */
  readonly taxedIn: CountryCode | null;
  /** Whether the rates there differ by the exact address, which is not known yet. */
  readonly followsAddress: boolean;
}

export interface Shopper {
  readonly buyer: Viewer;
  readonly currency: Currency;
}

/** As long as somebody has not said where they are, they pay what people in the country of the operator do. */
export const unknown: Taxed = { address: null, taxId: "", confirmedTaxId: null, taxExempt: false };

/** A visitor pays in the currency that they have chosen, or in that of the place, and a customer in that of the account. */
export const shopperOf = Effect.fn("Shoppers.shopperOf")(function* ({
  customerId,
  language,
  currency: wanted,
  country,
  region,
  prices,
  stranger = country === undefined ? unknown : { ...unknown, address: { country, area: "" } },
}: Visitor) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  if (Predicate.isNotNull(customerId)) {
    const { money, ...customer } = yield* asked(
      read.query.customers.findFirst({ where: { id: customerId }, with: { money: true } }),
    );
    const buyer = yield* Pricing.buyerOf({ ...customer, language });
    return {
      buyer: { ...buyer, prices: lookAt(prices, buyer.taxes), taxedIn: null, followsAddress: false },
      currency: Struct.pick(money, ["code", "decimals"]),
    } satisfies Shopper;
  }
  const place = stranger.address?.country ?? companyCountry(settings);
  const currency = Struct.pick(yield* Currencies.chosen(wanted, place), ["code", "decimals"]);
  const { followsAddress, isServed, relief, taxes } = yield* Taxes.of(stranger);
  return {
    buyer: {
      id: null,
      currency: currency.code,
      wording: yield* wordingFor({ language, region: region ?? null, timeZone: null }, settings),
      region: region ?? null,
      groupId: null,
      terms: { discount: Rate.zero, relief },
      taxes,
      isServed,
      // Who orders registers on the same day.
      billingDay: Pricing.billingDayOf(settings, today),
      seesHidden: false,
      prices: lookAt(prices, taxes),
      country: place,
      taxedIn: place,
      followsAddress,
    },
    currency,
  } satisfies Shopper;
});

/** What somebody wants to see in the prices. Where a service computes the taxes, nobody knows them before there is a cart. */
const lookAt = (prices: ListLook["prices"], taxes: Tax.Policy) => (Tax.asksService(taxes) ? undefined : prices);

/** Chooses for each text of the operator the language to show it in. */
export const textsFor =
  ({ wording }: Pricing.Buyer) =>
  (text: Translated) =>
    wording.find(text) ?? { text: "", language: wording.language };

/** The same for a text that need not be there. */
export const maybeTextFor =
  ({ wording }: Pricing.Buyer) =>
  (text: Translated): Found | null =>
    wording.find(text) ?? null;

/** What search engines are told in the language of the buyer, if the operator has written anything for them. */
export const searchTextsFor = ({ wording }: Pricing.Buyer, { description, title }: SearchTexts) => ({
  title: wording.find(title)?.text ?? null,
  description: wording.find(description)?.text ?? null,
});

/** An amount as it is listed, with the taxes of the reader in it or without them. */
export const listed = (
  amount: Amount.Amount,
  { prices, taxes }: Pick<Viewer, "prices" | "taxes">,
  what: Tax.Taxable,
): Amount.Amount => {
  if (prices === undefined) return amount;
  const { subtotal, total } = Tax.compute(taxes, [{ ...what, amount, tax: null }]);
  return prices === "with_taxes" ? total : subtotal;
};

/** What the reader is told of the taxes on what is listed. */
export const taxesFor = (
  { followsAddress, prices, taxedIn, taxes, wording }: Viewer,
  what: ReadonlyArray<Tax.Taxable>,
): ListedTaxes => ({
  country: taxedIn,
  followAddress: followsAddress,
  areIncluded: prices === undefined ? taxes.inclusive : prices === "with_taxes",
  kinds: pipe(
    Array.filter(what, Struct.get("taxable")),
    Array.map((kind) =>
      Array.filter(
        Array.map(Tax.saidOf(taxes, kind), ({ name, rate }) => ({ name: wording.translate(name), rate })),
        ({ name }) => name !== "",
      ),
    ),
    Array.dedupeWith(Equal.equals),
  ),
});

/** What something cost once, as whoever looks at it reads prices now. */
export const listedFor = (price: Amount.Amount, viewer: Viewer, what: Tax.Taxable): Amount.Amount =>
  listed(Pricing.charged({ price, setup: Amount.zero }, viewer, what).price, viewer, what);

/** What something costs whoever looks at it. */
export const offerFor = (cycle: Cycle.Cycle, fees: Fees, viewer: Viewer, what: Tax.Taxable): Offer => {
  const { price, setup } = Pricing.charged(fees, viewer, what);
  return { cycle, price: listed(price, viewer, what), setupFee: listed(setup, viewer, what) };
};
