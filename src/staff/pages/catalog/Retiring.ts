/** Ends the sale of a product, at once or on a later day, with what its address in the store leads to from then on. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { type Wording, Words } from "#components/Words";
import { ProductId } from "#domain/Ids";
import { type ProductEntry, Retirement } from "#domain/Products";
import { isSold } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

export class RetireProduct extends UiHttpApi.CommandService<RetireProduct>()("staff/RetireProduct", {
  ...commands,
  group: "catalog",
  endpoint: "retireProduct",
}) {}

class ForeseeRetirement extends UiHttpApi.QueryService<ForeseeRetirement>()("staff/ForeseeRetirement", {
  ...queries,
  group: "catalog",
  endpoint: "retirementOutlook",
}) {}

export const RetireForm = Form.about("RetireForm", ProductId, {
  input: Retirement,
  command: RetireProduct,
  args: (payload, id) => ({ params: { id }, payload }),
  needs: "catalog.change",
  isFleeting: true,
});

/** What stays as it is although the product is not sold any more. */
const RetirementEffects = Html.component({
  name: "RetirementEffects",
  props: Schema.Struct({ id: ProductId, services: Schema.Int }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { outlook: { query: ForeseeRetirement, args: ({ props: { id } }) => ({ params: { id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const own = texts.catalog.products;
      return Loaded(h, words, h.queries.outlook, ({ bundles, pendingOrders, promotions }) => {
        const effects = Array.filter(
          [
            { icon: "renew", name: own.continuing, count: h.props.services },
            { icon: "order", name: own.pendingOrders, count: pendingOrders },
            { icon: "coupon", name: own.namedBy, count: promotions },
            { icon: "cart", name: own.inBundles, count: bundles },
          ] as const,
          ({ count }) => count > 0,
        );
        return h.div.children(
          effects.length > 0 &&
            Effects(
              h,
              words,
              Array.map(effects, ({ count, icon, name }) => ({ icon, name, end: words.format.number(count) })),
            ),
        );
      });
    },
  })
  .pipe(Component.provide([ForeseeRetirement.layer]));

export const RetireInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  { catalog: { products: own } }: StaffTexts,
  form: Fields.Parts<typeof Retirement.Encoded>,
  /** The product among all of them, and where the page is without this form. */
  {
    back,
    entry,
    products,
  }: {
    readonly back: string;
    readonly entry: ProductEntry;
    readonly products: ReadonlyArray<ProductEntry>;
  },
) => {
  const fields = Fields.of(h, words, form);
  return fields.form(
    h.div.class("columns").children(
      fields.day(fields.cell("on"), { label: own.retiresOn }),
      // An add-on has no address that could lead anywhere.
      entry.place !== null &&
        fields.optionalSelect(fields.cell("replacementId"), {
          label: own.replacement,
          hint: own.replacementHint,
          options: Array.map(
            Array.filter(products, ({ id, place, status }) => id !== entry.id && place !== null && isSold(status)),
            ({ id, name }) => ({ value: id, label: words.translate(name) }),
          ),
        }),
    ),
    RetirementEffects(h, { props: { id: entry.id, services: entry.services } }),
    fields.finish(own.retire, back),
  );
};
