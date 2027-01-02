/** The form for a bundle, whether it is new or there already: its parts, and what they cost together. */
import { Array, Option, pipe, Schema, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import type { Fields } from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { scrolled } from "#components/Show";
import type { Wording } from "#components/Words";
import { type BundleContent, BundleInput, BundleTrial } from "#domain/Bundles";
import { Cycle } from "#domain/Cycle";
import { ProductId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import type { ProductEntry } from "#domain/Products";
import type { BundleChoosable } from "#domain/Selling";
import { DomainExtra, DomainKind, isSold } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { TriedBundle } from "./BundleTrial.ts";
import { AmountsFields, blankOff, type Off, OffFields } from "./DiscountFields.ts";
import { followingSlug, type Shelves } from "./Parts.ts";

export class GetBundle extends UiHttpApi.QueryService<GetBundle>()("staff/GetBundle", {
  ...queries,
  group: "staffBundles",
  endpoint: "get",
}) {}
export class GetBundleChoosable extends UiHttpApi.QueryService<GetBundleChoosable>()("staff/GetBundleChoosable", {
  ...queries,
  group: "staffBundles",
  endpoint: "choosable",
}) {}

export const filled = Form.filled(BundleInput);

export type Values = typeof BundleInput.Encoded;
type WrittenPart = Values["parts"][number];
type Of<Tag extends BundleContent["_tag"]> = Extract<WrittenPart["content"], { readonly _tag: Tag }>;

const product = (productId: string, cycle: Cycle | null): Of<"Product"> => ({
  _tag: "Product",
  productId,
  cycle,
  quantity: 1,
  choices: [],
  addons: [],
});
const domain: Of<"Domain"> = { _tag: "Domain", extensions: [], kinds: [], years: 1, extras: [] };

export const blank: Values = {
  name: {},
  slug: "",
  description: {},
  groupId: null,
  parts: [
    { content: product("", null), discount: null },
    { content: domain, discount: null },
  ],
  sums: null,
  recurring: false,
  startsOn: null,
  endsOn: null,
  maxUses: null,
};

/** What the form offers to choose from. */
export interface Offered extends Shelves {
  /** The default one first. */
  readonly currencies: ReadonlyArray<Currency>;
}

interface Context extends Offered {
  readonly words: Wording;
  readonly texts: StaffTexts;
}

/** What can be chosen for a product that is a part. */
const BundleProduct = Html.component({
  name: "BundleProduct",
  props: Schema.Struct({ id: ProductId, cycle: Schema.NullOr(Cycle) }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    choosable: {
      query: GetBundleChoosable,
      args: ({ props: { cycle, id } }) => ({ params: { id }, query: cycle === null ? {} : { cycle } }),
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ choosable: p.queries.choosable }),
});

/** The options and add-ons that the bundle chooses, with what each adds to the price. It leaves the others to the customer. */
const Chosen = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, words }: Context,
  fields: Fields<M, Whole>,
  cell: Form.Cell<Of<"Product">, Whole>,
  { addons, options, quantities }: BundleChoosable,
) => {
  const own = texts.catalog.bundles;
  const { common, document } = words.messages;
  const { value } = cell;
  // What an option costs depends on the cycle.
  const priced = (name: string, price: BundleChoosable["addons"][number]["price"]) =>
    value.cycle === null || price === null || price.amount === 0
      ? name
      : common.change.priced(name, words.format.money(price));
  return h.div.class("stack").children(
    quantities !== "one" && fields.integer(Form.at(cell, "quantity"), { label: document.quantity }),
    ...Array.map(options, ({ id, kind, name, unit, values }) => {
      const label = words.translate(name);
      const choice = Array.findFirst(value.choices, (one) => Array.some(values, (each) => each.id === one.value));
      const others = Array.filter(value.choices, (one) => !Array.some(values, (each) => each.id === one.value));
      const path = `${cell.path}.choices.${id}`;
      const choose = (chosen: string, quantity: number | null): Whole =>
        cell.set({ ...value, choices: quantity === null ? others : [...others, { value: chosen, quantity }] });
      const [only] = values;
      return h.div.key(id).children(
        kind === "select"
          ? fields.optionalSelect<string>(
              {
                path,
                value: Option.getOrNull(Option.map(choice, Struct.get("value"))),
                set: (chosen) => choose(chosen ?? "", chosen === null ? null : 1),
              },
              {
                label,
                none: own.open,
                options: Array.map(values, (each) => ({
                  value: each.id,
                  label: priced(words.translate(each.name), each.price),
                })),
              },
            )
          : kind === "toggle"
            ? fields.checkbox(
                { path, value: Option.isSome(choice), set: (isOn) => choose(only.id, isOn ? 1 : null) },
                { label: priced(label, only.price) },
              )
            : fields.optionalInteger(
                {
                  path,
                  value: Option.getOrNull(Option.map(choice, Struct.get("quantity"))),
                  set: (quantity) => choose(only.id, quantity),
                },
                { label: priced(label, only.price), none: own.open, unit: words.translate(unit) },
              ),
      );
    }),
    Array.isReadonlyArrayNonEmpty(addons) &&
      fields.group(
        `${cell.path}.addons`,
        { label: own.addons },
        ...Array.map(addons, ({ id, name, price, quantities: many }) => {
          const label = priced(words.translate(name), price);
          const others = Array.filter(value.addons, ({ productId }) => productId !== id);
          const quantity = Option.getOrNull(
            Option.map(
              Array.findFirst(value.addons, ({ productId }) => productId === id),
              ({ quantity: count = 1 }) => count,
            ),
          );
          const path = `${cell.path}.addons.${id}`;
          const have = (count: number | null) =>
            cell.set({ ...value, addons: count === null ? others : [...others, { productId: id, quantity: count }] });
          return many === "one"
            ? fields.checkbox({ path, value: quantity !== null, set: (isOn) => have(isOn ? 1 : null) }, { label })
            : fields.optionalInteger({ path, value: quantity, set: have }, { label });
        }),
      ),
  );
};

/** The cycle that a product begins with. One that is not paid again and again has only one. */
const cycleFor = ({ payType }: ProductEntry): Cycle | null => (payType === "recurring" ? null : payType);

const readProduct = Schema.decodeOption(ProductId);

const ProductFields = <M, Whole extends object>(
  h: Html.H<M>,
  context: Context,
  fields: Fields<M, Whole>,
  cell: Form.Cell<Of<"Product">, Whole>,
) => {
  const { products, texts, words } = context;
  const { catalog, titles } = texts;
  const { value } = cell;
  const { cycle: cycles } = words.messages.vocabulary;
  const entry = Array.findFirst(products, ({ id }) => id === value.productId);
  return [
    fields.select(
      {
        ...Form.at(cell, "productId"),
        // Another product has options of its own.
        set: (id) =>
          cell.set(
            product(
              id,
              pipe(
                Array.findFirst(products, (one) => one.id === id),
                Option.match({ onNone: () => null, onSome: cycleFor }),
              ),
            ),
          ),
      },
      {
        label: titles.Product,
        options: Array.flatMap(products, ({ id, name, place, status }) =>
          (place !== null && isSold(status)) || id === value.productId
            ? [{ value: id, label: words.translate(name) }]
            : [],
        ),
      },
    ),
    Option.exists(entry, ({ payType }) => payType === "recurring") &&
      fields.optionalSelect(Form.at(cell, "cycle"), {
        label: catalog.products.cycle,
        none: catalog.bundles.open,
        options: pipe(
          Cycle.literals,
          Array.filter(
            (cycle) =>
              cycle === value.cycle ||
              Option.exists(entry, ({ otherPrices, prices }) =>
                Array.some([...prices, ...otherPrices], (price) => price.cycle === cycle),
              ),
          ),
          Array.map((cycle) => ({ value: cycle, label: cycles[cycle] })),
        ),
      }),
    Option.match(readProduct(value.productId), {
      onNone: () => null,
      onSome: (id) =>
        BundleProduct(h, {
          key: id,
          props: { id, cycle: value.cycle },
          view: ({ choosable }) => Loaded(h, words, choosable, (found) => Chosen(h, context, fields, cell, found)),
        }),
    }),
  ] as const;
};

const DomainFields = <M, Whole extends object>(
  { texts: { catalog, sales, titles }, words }: Context,
  fields: Fields<M, Whole>,
  cell: Form.Cell<Of<"Domain">, Whole>,
) => {
  const { promotions } = catalog;
  const { domainExtra, domainKind } = words.messages.vocabulary;
  return [
    fields.lines(Form.at(cell, "extensions"), { label: titles.Extensions, hint: promotions.emptyMeansAll }),
    fields.checks(Form.at(cell, "kinds"), {
      label: promotions.domainKinds,
      hint: promotions.noneMeansAll,
      options: Array.map(DomainKind.literals, (value) => ({ value, label: domainKind[value] })),
    }),
    fields.optionalInteger(Form.at(cell, "years"), { label: promotions.years, none: catalog.bundles.open }),
    fields.checks(Form.at(cell, "extras"), {
      label: sales.domain.extras,
      options: Array.map(DomainExtra.literals, (value) => ({ value, label: domainExtra[value] })),
    }),
  ] as const;
};

/** What is taken off a part. An amount is for a term that the bundle has chosen. */
const DiscountOf = <M, Whole extends object>(
  { currencies, texts: { catalog } }: Context,
  fields: Fields<M, Whole>,
  { path, set, value }: Form.Cell<Off | null, Whole>,
  { _tag, ...content }: WrittenPart["content"],
) => {
  const { discount: label, kinds } = catalog.promotions;
  const isOpen = ("cycle" in content && content.cycle === null) || ("years" in content && content.years === null);
  return [
    fields.optionalSelect<Off["_tag"]>(
      {
        path: `${path}._tag`,
        value: value?._tag ?? null,
        set: (tag) => set(tag === null ? null : blankOff(tag, value)),
      },
      {
        label,
        options: Array.flatMap(Struct.keys(kinds), (kind) =>
          kind !== value?._tag &&
          ((isOpen && (kind === "Fixed" || kind === "Override")) || (_tag === "Domain" && kind === "FreeSetup"))
            ? []
            : [{ value: kind, label: kinds[kind] }],
        ),
      },
    ),
    value !== null && OffFields(fields, catalog, { path, set, value }, currencies),
  ] as const;
};

const read = Schema.decodeOption(BundleTrial);

export const BundleInputs = <M>(
  h: Html.H<M>,
  context: Context,
  fields: Fields<M, Values>,
  form: Form.Cell<Values, Values>,
) => {
  const { currencies, groups, products, texts, words } = context;
  const { catalog, titles } = texts;
  const { promotions } = catalog;
  const own = catalog.bundles;
  const { value } = form;
  const parts = fields.cell("parts");
  const nameOf = ({ content }: WrittenPart, index: number): string =>
    content._tag === "Domain"
      ? titles.Domain
      : pipe(
          Array.findFirst(products, ({ id }) => id === content.productId),
          Option.match({
            onNone: () => own.part(words.format.number(index + 1)),
            onSome: ({ name }) => words.translate(name),
          }),
        );

  const partOf = (cell: Form.Cell<WrittenPart, Values>, index: number) => {
    const { content } = cell.value;
    const { path, set } = Form.at(cell, "content");
    const title = nameOf(cell.value, index);
    return Part(
      h,
      { title, more: fields.placing(parts, index, true, title) },
      h.div
        .class("stack")
        .children(
          ...(content._tag === "Product"
            ? ProductFields(h, context, fields, { path, set, value: content })
            : DomainFields(context, fields, { path, set, value: content })),
          ...(value.sums === null ? DiscountOf(context, fields, Form.at(cell, "discount"), content) : []),
        ),
    )
      .key(`${index}`)
      .attrs({ role: "group", "aria-label": title });
  };

  return h.div.class("parts").children(
    h.div.class("stack stack-l").children(
      h.section.class("form-pairs").children(
        h.div.class("stack").children(
          h.h2(titles.Bundle),
          fields.translated(
            {
              ...fields.cell("name"),
              set: (name) => ({
                ...value,
                name,
                slug: followingSlug(value.slug, { from: value.name, to: name }, words),
              }),
            },
            { label: catalog.name },
          ),
          fields.text(fields.cell("slug"), { label: catalog.address }),
          fields.optionalSelect<string>(fields.cell("groupId"), {
            label: catalog.products.group,
            none: own.noGroup,
            options: Array.map(groups, ({ id, name }) => ({ value: id, label: words.translate(name) })),
          }),
          fields.translated(fields.cell("description"), { label: catalog.description, rows: 3 }),
        ),
      ),
      ...Array.map(Form.entriesOf(parts), partOf),
      h.div
        .class("row")
        .children(
          fields.changes(own.addProduct, Form.added(parts, { content: product("", null), discount: null }), "add"),
          fields.changes(own.addDomain, Form.added(parts, { content: domain, discount: null }), "add"),
        ),
      h.section.class("form").children(
        h.h2(own.pricing.label),
        fields.segments(
          {
            path: "sums-isOn",
            value: value.sums === null ? "parts" : "sum",
            set: (next) =>
              next === "parts"
                ? { ...value, sums: null }
                : { ...value, sums: {}, parts: Array.map(value.parts, (part) => ({ ...part, discount: null })) },
          },
          {
            label: own.pricing.label,
            options: Array.map(["parts", "sum"] as const, (which) => ({ value: which, label: own.pricing[which] })),
          },
        ),
        value.sums !== null &&
          AmountsFields(fields, { path: "sums", value: value.sums, set: (sums) => ({ ...value, sums }) }, currencies, {
            label: own.price,
            hint: own.priceHint,
          }),
        fields.checkbox(fields.cell("recurring"), { label: promotions.recurring }),
      ),
      h.section
        .class("form-pairs")
        .children(
          h.div
            .class("stack")
            .children(
              h.h2(promotions.duration),
              fields.optionalDay(fields.cell("startsOn"), { label: promotions.startsOn }),
              fields.optionalDay(fields.cell("endsOn"), { label: promotions.endsOn }),
              fields.optionalInteger(fields.cell("maxUses"), { label: promotions.maxUses, none: promotions.unlimited }),
            ),
        ),
    ),
    // Nothing before what decides the price is whole. What does not fit beside the form is reached with the keyboard too.
    ...Option.match(read(Struct.pick(value, ["parts", "sums"])), {
      onNone: () => [],
      onSome: (terms) => [
        h.aside
          .class("sum")
          .attrs(scrolled(own.trial))
          .children(TriedBundle(h, { props: { terms, names: Array.map(value.parts, nameOf) } })),
      ],
    }),
  );
};
