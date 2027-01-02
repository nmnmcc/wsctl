/**
 * The field with which staff take the words and the price of something that they write on an invoice from a product.
 */
import { Array, Function, Option, pipe, Schema, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import { Loaded } from "#components/Loaded";
import type { Wording } from "#components/Words";
import type { ProductOffer } from "#domain/Billables";
import type { Currency } from "#domain/Money";
import { CurrencyCode } from "#domain/Text";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "./Client.ts";

export class ListProductOffers extends UiHttpApi.QueryService<ListProductOffers>()("staff/ListProductOffers", {
  ...queries,
  group: "staffBilling",
  endpoint: "productOffers",
}) {}

const ProductOffers = Html.component({
  name: "ProductOffers",
  props: Schema.Struct({ currency: CurrencyCode }),
  model: Schema.Null,
  message: Schema.Never,
  queries: { offers: { query: ListProductOffers, args: ({ props: { currency } }) => ({ query: { currency } }) } },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ offers: p.queries.offers }),
});

/** One thing that a product costs: what is paid for each of its cycles, or once at its start. */
type Cost = Omit<ProductOffer, "setup">;
type Costs = Array.NonEmptyReadonlyArray<Cost>;

/** What an order of the product has lines for. */
const costsOf = ({ setup, ...offer }: ProductOffer): Costs => [
  offer,
  ...(setup === null
    ? []
    : [{ ...offer, ...setup, description: {}, cycle: "onetime", isOrderable: false } satisfies Cost]),
];

/** What a form has of a product as long as nobody has changed it, and what it holds once the product is left out again. */
interface Kept<Whole> {
  readonly isTaken: (cost: Cost) => boolean;
  readonly without: Whole;
}

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
}

interface Choice<Whole> {
  readonly key: string;
  readonly label: string;
  readonly isTaken: boolean;
  /** What the form holds once this was chosen. */
  readonly taken: Whole;
}

const ChoiceField = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: Reads,
  form: Fields.Parts<Whole>,
  currency: Currency,
  choicesOf: (offer: ProductOffer) => ReadonlyArray<Choice<Whole>>,
  without = form.whole.value,
) =>
  ProductOffers(h, {
    props: { currency: currency.code },
    view: ({ offers }) =>
      Loaded(h, words, offers, (found) => {
        const choices = Array.flatMap(found, choicesOf);
        const chosen = Array.findFirst(choices, Struct.get("isTaken"));
        return h.div(
          Array.isReadonlyArrayNonEmpty(choices) &&
            Fields.of(h, words, form).optionalSelect<string>(
              {
                path: "fromProduct",
                value: Option.match(chosen, { onNone: () => null, onSome: ({ key }) => key }),
                set: (key) =>
                  pipe(
                    choices,
                    Array.findFirst((choice) => choice.key === key),
                    Option.match({ onNone: () => without, onSome: ({ taken }) => taken }),
                  ),
              },
              {
                label: texts.billing.billables.fromProduct,
                options: Array.map(choices, ({ key, label }) => ({ value: key, label })),
              },
            ),
        );
      }),
  });

const labelOf = ({ texts, words }: Reads, { cycle, name }: Pick<Cost, "cycle" | "name">, price: string) =>
  texts.billing.billables.offer(words.translate(name), words.messages.vocabulary.cycle[cycle], price);

/**
 * For a form about one thing, where what a product costs at its start is a choice of its own. `take` says what the form
 * holds once one was chosen.
 */
export const ProductField = <M, Whole extends object>(
  h: Html.H<M>,
  reads: Reads,
  form: Fields.Parts<Whole>,
  currency: Currency,
  take: (cost: Cost) => Whole,
  { isTaken, without }: Kept<Whole> = { isTaken: Function.constFalse, without: form.whole.value },
) =>
  ChoiceField(
    h,
    reads,
    form,
    currency,
    (offer) =>
      Array.map(costsOf(offer), (cost, index) => ({
        key: `${offer.id}.${offer.cycle}.${index}`,
        label: labelOf(reads, cost, reads.words.format.money({ amount: cost.price, currency })),
        isTaken: isTaken(cost),
        taken: take(cost),
      })),
    without,
  );

/** For a form with several lines, which has one for each thing that the product costs. It is empty again after each choice. */
export const ProductLinesField = <M, Whole extends object>(
  h: Html.H<M>,
  reads: Reads,
  form: Fields.Parts<Whole>,
  currency: Currency,
  take: (costs: Costs) => Whole,
) => {
  const money = (amount: ProductOffer["price"]) => reads.words.format.money({ amount, currency });
  return ChoiceField(h, reads, form, currency, (offer) => {
    const { cycle, id, price, setup } = offer;
    return [
      {
        key: `${id}.${cycle}`,
        label: labelOf(
          reads,
          offer,
          setup === null ? money(price) : reads.texts.billing.billables.withSetup(money(price), money(setup.price)),
        ),
        isTaken: false,
        taken: take(costsOf(offer)),
      },
    ];
  });
};
