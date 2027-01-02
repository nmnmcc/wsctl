/** What a promotion would do to an order that somebody might place, as long as it is being written. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { PlaceForm } from "#components/Address";
import { Field, Segments, SelectField, Several, TextField } from "#components/Control";
import { Loaded } from "#components/Loaded";
import { currencyChoices as namesOf } from "#components/Profile";
import { Part } from "#components/Record";
import { Facts, Notice } from "#components/Show";
import { Rows } from "#components/Table";
import { Words } from "#components/Words";
import { type Amount, times as multiplied } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { Cycle } from "#domain/Cycle";
import type { ExtensionEntry } from "#domain/ExtensionPrices";
import { CustomerId, ProductId } from "#domain/Ids";
import { Currency, perhaps } from "#domain/Money";
import { PromotionTrial, type PromotionTrialResult, wholeOff } from "#domain/Promotions";
import { CountryCode, Extension } from "#domain/Text";
import { DomainKind } from "#domain/Vocabulary";
import { countries } from "#localization/Names";

import { queries } from "../../Client.ts";
import { customerQueries, WhichCustomer } from "../../CustomerField.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListExtensions } from "./Parts.ts";

class TryPromotion extends UiHttpApi.QueryService<TryPromotion>()("staff/TryPromotion", {
  ...queries,
  group: "catalog",
  endpoint: "tryPromotion",
}) {}

const Props = Schema.Struct({
  /** Nothing before what decides the price is whole. */
  terms: Schema.NullOr(PromotionTrial.fields.promotion),
  isForDomains: Schema.Boolean,
  maxUses: Schema.NullOr(Schema.Finite),
  products: Schema.Array(
    Schema.Struct({
      id: ProductId,
      name: Schema.String,
      cycles: Schema.Array(Cycle),
      /** The products that it is an add-on for. */
      parents: Schema.Array(ProductId),
    }),
  ),
  /** The default one first. */
  currencies: Schema.Array(Currency),
});

/** Where nothing is in the cart although something could be. */
const none = "none";
const Nothing = Schema.Literal(none);

/** What was picked. As long as nothing was, the first is tried that the promotion is for, by somebody new and today. */
const Picked = Schema.Struct({
  isNew: Schema.Boolean,
  customer: Schema.NullOr(CustomerId),
  country: Schema.NullOr(CountryCode),
  currency: Schema.NullOr(Schema.String),
  on: Schema.NullOr(Schema.String),
  product: Schema.NullOr(Schema.Union([Nothing, ProductId])),
  cycle: Schema.NullOr(Cycle),
  addons: Schema.Array(ProductId),
  extension: Schema.NullOr(Schema.Union([Nothing, Extension])),
  kind: Schema.NullOr(DomainKind),
});
type Props = typeof Props.Type;
type Priced = Pick<PromotionTrialResult["items"][number], "listed" | "off" | "price">;

const oneOf = <A>(all: ReadonlyArray<A>, is: (one: A) => boolean): A | undefined =>
  Option.getOrUndefined(Array.findFirst(all, is));

const productIn = (
  picked: typeof Picked.Type,
  { isForDomains, products, terms }: Props,
): { readonly productId: ProductId; readonly cycle: Cycle; readonly addons: ReadonlyArray<ProductId> } | undefined => {
  // What nobody orders by itself is in no cart without the product that it is for.
  const sold = Array.filter(products, ({ parents }) => Array.isReadonlyArrayEmpty(parents));
  const wanted = picked.product ?? (isForDomains ? none : (terms?.products[0] ?? sold[0]?.id));
  const product = wanted === none ? undefined : (oneOf(sold, ({ id }) => id === wanted) ?? sold[0]);
  if (product === undefined) return undefined;
  const cycle =
    oneOf(product.cycles, (one) => one === picked.cycle) ??
    oneOf(product.cycles, (one) => Array.contains(terms?.cycles ?? [], one)) ??
    product.cycles[0];
  const addons = Array.filter(picked.addons, (addon) =>
    Array.some(products, ({ id, parents }) => id === addon && Array.contains(parents, product.id)),
  );
  return cycle === undefined ? undefined : { productId: product.id, cycle, addons };
};

const domainIn = (
  picked: typeof Picked.Type,
  { isForDomains, terms }: Props,
  extensions: ReadonlyArray<ExtensionEntry>,
): PromotionTrial["domains"][number] | undefined => {
  const named = terms?.subject._tag === "Domains" ? terms.subject : null;
  const extension =
    picked.extension ?? (isForDomains ? (named?.extensions[0] ?? extensions[0]?.extension) : undefined) ?? none;
  return extension === none
    ? undefined
    : {
        extension,
        kind:
          picked.kind ?? oneOf(DomainKind.literals, (kind) => Array.contains(named?.kinds ?? [], kind)) ?? "register",
        years: named?.years[0] ?? 1,
      };
};

const read = Schema.decodeOption(CalendarDate);

const Message = UiSchema.TaggedEnum({
  Bought: { isNew: Schema.Boolean },
  CustomerPicked: { id: CustomerId },
  CountryPicked: { country: CountryCode },
  CurrencyPicked: { currency: Schema.String },
  DayTyped: { on: Schema.String },
  ProductPicked: { product: Schema.Union([Nothing, ProductId]) },
  CyclePicked: { cycle: Cycle },
  AddonsPicked: { addons: Schema.Array(ProductId) },
  ExtensionPicked: { extension: Schema.Union([Nothing, Extension]) },
  KindPicked: { kind: DomainKind },
});

export const TriedPromotion = Html.component({
  name: "TriedPromotion",
  props: Props,
  model: Picked,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    extensions: { query: ListExtensions, args: () => ({ query: {} }) },
    trial: {
      query: TryPromotion,
      args: ({ model, props, queries: { extensions }, reads: { words } }) => {
        const product = productIn(model, props);
        const domain = domainIn(
          model,
          props,
          Option.getOrElse(AsyncResult.value(extensions), Array.empty<ExtensionEntry>),
        );
        const currency = oneOf(props.currencies, ({ code }) => code === model.currency) ?? props.currencies[0];
        const on = Option.getOrUndefined(read(model.on ?? words.today));
        const buyer = model.isNew
          ? currency === undefined
            ? undefined
            : ({ _tag: "Newcomer", country: model.country, currency: currency.code } as const)
          : model.customer === null
            ? undefined
            : ({ _tag: "Customer", customerId: model.customer } as const);
        const isEmpty = product === undefined && domain === undefined;
        return props.terms === null || isEmpty || on === undefined || buyer === undefined
          ? undefined
          : {
              payload: {
                promotion: props.terms,
                buyer,
                on,
                products: product === undefined ? [] : [product],
                domains: domain === undefined ? [] : [domain],
              },
            };
      },
      debounce: "400 millis",
    },
  },
})
  .make({
    init: () => ({
      isNew: true,
      customer: null,
      country: null,
      currency: null,
      on: null,
      product: null,
      cycle: null,
      addons: [],
      extension: null,
      kind: null,
    }),
    update: {
      Bought: ($, { isNew }) => $.evolve({ isNew: () => isNew }),
      CustomerPicked: ($, { id }) => $.evolve({ customer: () => id }),
      CountryPicked: ($, { country }) => $.evolve({ country: () => country }),
      CurrencyPicked: ($, { currency }) => $.evolve({ currency: () => currency }),
      DayTyped: ($, { on }) => $.evolve({ on: () => on }),
      ProductPicked: ($, { product }) => $.evolve({ product: () => product }),
      CyclePicked: ($, { cycle }) => $.evolve({ cycle: () => cycle }),
      AddonsPicked: ($, { addons }) => $.evolve({ addons: () => addons }),
      ExtensionPicked: ($, { extension }) => $.evolve({ extension: () => extension }),
      KindPicked: ($, { kind }) => $.evolve({ kind: () => kind }),
    },
    view: (h, model) => {
      const { texts, visit, words } = h.reads;
      const { catalog, titles } = texts;
      const { format, messages } = words;
      const { trial: own, ...promotions } = catalog.promotions;
      const { currencies, maxUses, products } = h.props;
      const extensions = Option.getOrElse(AsyncResult.value(h.queries.extensions), Array.empty<ExtensionEntry>);
      const product = productIn(model, h.props);
      const domain = domainIn(model, h.props, extensions);
      const on = model.on ?? words.today;

      const about = (name: string, label: string) => ({ id: h.id(name), name: h.id(name), label, isRequired: true });
      const kinds = {
        register: catalog.extensions.register,
        transfer: catalog.extensions.transfer,
      };
      const newcomer = [
        PlaceForm(h, {
          props: { country: Option.none(), language: words.language },
          view: ({ codes }) =>
            SelectField(h, words, {
              ...about("country", own.country),
              options: countries(format, codes),
              value: model.country ?? visit.site.companyCountry,
              onPick: (country) => Message.CountryPicked({ country }),
            }),
        }),
        currencies.length > 1 &&
          SelectField(h, words, {
            ...about("currency", promotions.currency),
            options: namesOf(words, currencies),
            value: model.currency ?? currencies[0]?.code ?? null,
            onPick: (currency) => Message.CurrencyPicked({ currency }),
          }),
      ];
      const addons = Array.filter(
        products,
        ({ parents }) => product !== undefined && Array.contains(parents, product.productId),
      );
      const cart = [
        SelectField(h, words, {
          ...about("product", titles.Product),
          options: [
            { value: none, label: own.none },
            ...Array.flatMap(products, ({ id, name, parents }) =>
              Array.isReadonlyArrayEmpty(parents) ? [{ value: id, label: name }] : [],
            ),
          ],
          value: product?.productId ?? none,
          onPick: (picked) => Message.ProductPicked({ product: picked }),
        }),
        product !== undefined &&
          SelectField(h, words, {
            ...about("cycle", catalog.products.cycle),
            options: Array.map(
              Array.flatMap(products, ({ cycles, id }) => (id === product.productId ? cycles : [])),
              (cycle) => ({ value: cycle, label: messages.vocabulary.cycle[cycle] }),
            ),
            value: product.cycle,
            onPick: (cycle) => Message.CyclePicked({ cycle }),
          }),
        Array.isReadonlyArrayNonEmpty(addons) &&
          Field(
            h,
            words,
            { ...about("addons", titles.Addons), isRequired: false },
            Several(h, words, {
              ...about("addons", titles.Addons),
              options: Array.map(addons, ({ id, name }) => ({ value: id, label: name })),
              value: product?.addons ?? [],
              onChosen: (chosen) => Message.AddonsPicked({ addons: chosen }),
            }),
          ),
        SelectField(h, words, {
          ...about("extension", catalog.extensions.extension),
          options: [
            { value: none, label: own.none },
            ...Array.map(extensions, ({ extension }) => ({ value: extension, label: format.host(extension) })),
          ],
          value: domain?.extension ?? none,
          onPick: (extension) => Message.ExtensionPicked({ extension }),
        }),
        domain !== undefined &&
          SelectField(h, words, {
            ...about("kind", promotions.domainKinds),
            options: Array.map(DomainKind.literals, (value) => ({ value, label: kinds[value] })),
            value: domain.kind,
            onPick: (kind) => Message.KindPicked({ kind }),
          }),
      ];

      const outcome = (result: PromotionTrialResult) => {
        const { currency, isEstimate, items, renewals, rule, taxes, taxInclusive, total } = result;
        const money = (amount: Amount) => format.money({ amount, currency });
        const expected = (amount: Amount) => format.money(perhaps(isEstimate, { amount, currency }));
        const taken = wholeOff(result);
        const prices = <Row extends Priced>() =>
          [
            { name: own.listed, isNumber: true, cell: ({ listed }: Row) => money(listed) },
            { name: promotions.discount, isNumber: true, cell: ({ off }: Row) => (off === 0 ? "–" : money(off)) },
            { name: catalog.prices.price, isNumber: true, cell: ({ price }: Row) => h.strong(money(price)) },
          ] as const;
        const paid = Array.map(items, (item, index) => ({ ...item, index }));
        // The days say enough as long as all are paid equally often.
        const isMixed = Array.dedupe(Array.map(renewals, ({ cycle }) => cycle)).length > 1;
        return h.div.class("stack stack-l").children(
          rule !== null && Notice(h, "warn", messages.rule[rule]),
          Array.isReadonlyArrayNonEmpty(paid) &&
            Rows(h, words, {
              rows: paid,
              isFixed: true,
              key: ({ index }) => `${index}`,
              columns: [
                {
                  name: own.item,
                  cell: ({ setup, what }) =>
                    h.div.children(
                      what._tag === "Product"
                        ? words.translate(what.name)
                        : own.domain(
                            format.host(what.extension),
                            kinds[what.kind],
                            catalog.extensions.years(format.count(what.years)),
                          ),
                      setup > 0 && h.div.class("faint small").children(`${catalog.prices.setupFee} · ${money(setup)}`),
                    ),
                },
                ...prices<(typeof paid)[number]>(),
              ],
              sums: [
                ...Array.map(taxes, ({ amount, name }) => ({
                  label: taxInclusive ? own.includes(name) : name,
                  value: expected(amount),
                  isTotal: false,
                })),
                { label: own.total, value: expected(total), isTotal: true },
              ],
            }),
          Array.isReadonlyArrayNonEmpty(renewals) &&
            Part(
              h,
              { title: own.renewals },
              Rows(h, words, {
                rows: renewals,
                isFixed: true,
                key: ({ cycle, from }) => `${cycle} ${from}`,
                columns: [
                  {
                    name: messages.document.dueOn,
                    cell: ({ cycle, from, until }) =>
                      h.div.children(
                        until === null
                          ? promotions.from(format.day(from))
                          : until === from
                            ? format.day(from)
                            : promotions.between(format.day(from), format.day(until)),
                        isMixed && h.div.class("faint small").children(messages.vocabulary.cycle[cycle]),
                      ),
                  },
                  ...prices<(typeof renewals)[number]>(),
                ],
              }),
            ),
          taken !== null &&
            taken > 0 &&
            Part(
              h,
              { title: own.taken },
              Facts(h, [
                [own.perOrder, money(taken)],
                [promotions.maxUses, maxUses === null ? promotions.unlimited : format.number(maxUses)],
                [own.total, maxUses === null ? null : h.strong(money(multiplied(taken, maxUses)))],
              ]),
            ),
        );
      };

      return h.aside.class("sum").children(
        Part(
          h,
          { title: own.title },
          h.div.class("stack").children(
            // Who may not see the customers tries it for somebody new.
            visit.sees("Customers") &&
              Segments(h, {
                label: titles.Customer,
                name: h.id("buyer"),
                options: [
                  { value: "new", label: own.newcomer },
                  { value: "known", label: titles.Customer },
                ],
                value: model.isNew ? "new" : "known",
                onPick: (who) => Message.Bought({ isNew: who === "new" }),
              }),
            !model.isNew &&
              WhichCustomer(h, {
                props: model.customer === null ? {} : { chosen: model.customer },
                onEmit: { Picked: ({ id }) => Message.CustomerPicked({ id }) },
              }),
            h.div.class("form-pairs").children(
              h.div.class("stack").children(
                ...(model.isNew ? newcomer : []),
                TextField(h, words, {
                  ...about("on", own.on),
                  type: "date",
                  value: on,
                  // Without a day there is nothing to reckon with.
                  problem: Option.isNone(read(on))
                    ? messages.common.problem(format).Missing({ _tag: "Missing" })
                    : undefined,
                  onUpdate: (typed) => Message.DayTyped({ on: typed }),
                }),
                ...cart,
              ),
            ),
          ),
        ),
        (product !== undefined || domain !== undefined) &&
          h.props.terms !== null &&
          (model.isNew || model.customer !== null) &&
          Loaded(h, words, h.queries.trial, outcome),
      );
    },
  })
  .pipe(Component.provide([ListExtensions.layer, TryPromotion.layer, customerQueries]));
