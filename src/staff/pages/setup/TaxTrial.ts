/** What customers would pay for a product, each kind of them in some countries, by the tax rules as they are now. */
import { Array, Option, Order, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListPlaces } from "#components/Address";
import { Filter, FilterChoice } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { Amount } from "#domain/Amount";
import { memberStates } from "#domain/EuropeanUnion";
import { ProductId } from "#domain/Ids";
import { Currency, perhaps } from "#domain/Money";
import { PaidCycle } from "#domain/Prices";
import { zero } from "#domain/Rate";
import { taxesOf } from "#domain/Tax";
import { applied, isInUnion, isOtherState, taxation, TaxRuleView, unruledStates } from "#domain/TaxRules";
import { buyers, paid } from "#domain/TaxTrial";
import { CountryCode } from "#domain/Text";
import { countries } from "#localization/Names";

import { taxesText } from "../../Taxes.ts";
import { Texts } from "../../Texts.ts";
import { ListProducts } from "../catalog/Parts.ts";

/** So many other countries are shown until somebody chooses one. */
const others = 2;

/** What decides the taxes besides the rules. */
export const Calculation = Schema.Struct({
  taxes: Schema.Boolean,
  sellsInUnion: Schema.Boolean,
  taxCompound: Schema.Boolean,
  taxInclusive: Schema.Boolean,
  taxPerLine: Schema.Boolean,
});

export const TaxTrial = Html.component({
  name: "TaxTrial",
  props: Schema.Struct({
    /** Where the operator is. */
    home: Schema.Struct({ country: CountryCode, area: Schema.String }),
    currency: Currency,
    calculation: Calculation,
    /** Whether that is what the draft says, and customers still pay by something else. */
    isDrafted: Schema.Boolean,
    rules: Schema.Array(TaxRuleView),
    /** The countries whose taxes a service computes. */
    asked: Schema.Array(CountryCode),
    product: Schema.optionalKey(ProductId),
    country: Schema.optionalKey(CountryCode),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    products: { query: ListProducts, args: () => ({}) },
    places: { query: ListPlaces, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { setup, titles } = texts;
      const own = setup.taxRules;
      const { format, messages, translate } = words;
      const { asked, calculation, country, currency, home, isDrafted, product, rules } = h.props;
      const money = (amount: Amount) => format.money({ amount, currency });
      const expected = ({ isEstimate }: { readonly isEstimate: boolean }, amount: Amount) =>
        format.money(perhaps(isEstimate, { amount, currency }));

      return Loaded(
        h,
        words,
        AsyncResult.all({ places: h.queries.places, products: h.queries.products }),
        ({ places, products }) => {
          /** What has a price at all, with the one of its shortest cycle. */
          const priced = Array.getSomes(
            Array.map(products, ({ id, name, prices, taxClassId }) =>
              pipe(
                PaidCycle.literals,
                Array.findFirst((cycle) => Array.findFirst(prices, (each) => each.cycle === cycle)),
                Option.map(({ price }) => ({ id, name: translate(name), price, taxClassId })),
              ),
            ),
          );
          const nameOf = ({ name, price: amount }: (typeof priced)[number]) => `${name} · ${money(amount)}`;
          const [usual] = priced;
          const chosen = Option.orElse(
            Array.findFirst(priced, ({ id }) => id === product),
            () => Array.head(priced),
          );
          const { price, taxClassId } = Option.getOrElse(chosen, () => ({
            // Without products it is told by something that costs a hundred.
            price: Amount.make(100 * 10 ** currency.decimals),
            taxClassId: null,
          }));
          /** Those where most customers are. */
          const frequent = pipe(
            rules,
            Array.filter(({ area, level }) => area === null && level === 1),
            Array.sortBy(Order.mapInput(Order.flip(Order.Number), ({ customers }) => customers)),
            Array.map((rule) => Option.fromNullOr(rule.country)),
            Array.getSomes,
            Array.dedupe,
            Array.filter((other) => other !== home.country),
            Array.take(others),
          );
          /** A company in the European Union sees what somebody in another state of it pays, whether a rule says so or not. */
          const isAbroad = (state: string | null) => state !== null && isOtherState(home.country, state);
          const neighbour =
            isInUnion(home.country) && !Array.some(frequent, isAbroad)
              ? Array.take(Array.filter(memberStates, isAbroad), 1)
              : [];
          const usualPlaces = [...frequent, ...neighbour];
          const unruled = unruledStates(rules, home.country);
          const elsewhere =
            country === undefined ? usualPlaces : Array.filter([country], (other) => other !== home.country);
          const taxes = taxation(Array.map(rules, applied), { ...calculation, companyAddress: home }, {}, asked);

          const tried = Array.map(buyers(home.country, [home.country, ...elsewhere]), (buyer) => ({
            ...buyer,
            isSold: calculation.sellsInUnion || buyer.kind === "checked" || !isAbroad(buyer.country),
            ...paid(taxes, buyer.country === home.country ? { ...buyer, area: home.area } : buyer, price, taxClassId),
          }));

          return Part(
            h,
            { title: own.trial, more: isDrafted && Status(h, "warn", setup.versions.byDraft) },
            Filter(
              h,
              usual !== undefined &&
                FilterChoice({
                  label: setup.currencies.product,
                  name: "product",
                  value: product,
                  none: nameOf(usual),
                  options: Array.map(Array.drop(priced, 1), (each) => ({ value: each.id, label: nameOf(each) })),
                }),
              FilterChoice({
                label: messages.common.country,
                name: "country",
                value: country,
                none: format.list(Array.map([home.country, ...usualPlaces], (code) => format.country(code))),
                options: countries(format, places.countries),
              }),
            ),
            Table(h, words, {
              rows: tried,
              key: (row) => `${row.country} ${row.kind}`,
              empty: { add: null },
              columns: [
                { name: titles.Customer, cell: (row) => own.buyers[row.kind](format.country(row.country)) },
                {
                  name: own.rule,
                  cell: ({ country: at, isSold, kind, policy }) => {
                    const paidTaxes = taxesText(words, policy, taxClassId);
                    return !isSold
                      ? own.unsold
                      : kind !== "checked" && Array.contains(unruled, at)
                        ? Status(h, "warn", paidTaxes ?? format.rate(zero))
                        : paidTaxes;
                  },
                },
                { name: own.net, isNumber: true, cell: ({ isSold, totals }) => isSold && money(totals.subtotal) },
                {
                  name: own.tax,
                  isNumber: true,
                  cell: ({ isSold, totals }) => isSold && expected(totals, taxesOf(totals)),
                },
                {
                  name: own.total,
                  isNumber: true,
                  cell: ({ isSold, totals }) => isSold && h.strong(expected(totals, totals.total)),
                },
              ],
            }),
          );
        },
      );
    },
  })
  .pipe(Component.provide([ListProducts.layer]));
