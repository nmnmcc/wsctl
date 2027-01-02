/** The fields for what staff sell: a product with what can be chosen for it, a domain, and a discount. */
import { Array, Option, pipe, Record, Schema, String, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";
import { makeComboboxFilter } from "effect/ui/kit";

import { ChoiceField, settingsOf } from "#components/Choices";
import { QuestionFields } from "#components/CustomFields";
import { nameLanguages } from "#components/domain/NameLanguages";
import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import type { Wording } from "#components/Words";
import type { AskedField } from "#domain/CustomFields";
import { Cycle, Recurring } from "#domain/Cycle";
import { CustomerId, ProductId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import { noNumber } from "#domain/Problem";
import { questionsWith } from "#domain/RegistryFields";
import type {
  Assortment,
  Choosable,
  OwnDomainFees,
  OwnFees,
  Reduction,
  SellableBundle,
  SellableProduct,
} from "#domain/Selling";
import { extensionOf, HostName, isInternational } from "#domain/Text";
import { DomainExtra, DomainKind, type Quantities } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { partIn, rangeOf, usual, type Written, type WrittenItem } from "./OrderInput.ts";

export class GetChoosable extends UiHttpApi.QueryService<GetChoosable>()("staff/GetChoosable", {
  ...queries,
  group: "selling",
  endpoint: "choosable",
}) {}

/** What can be chosen with a product. */
export const ChosenProduct = Html.component({
  name: "ChosenProduct",
  props: Schema.Struct({ id: CustomerId, productId: ProductId, cycle: Cycle }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    choosable: {
      query: GetChoosable,
      args: ({ props: { cycle, id, productId } }) => ({ params: { id, productId }, query: { cycle } }),
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ choosable: p.queries.choosable }),
});

/** What the fields read of the page that they are on. */
export interface Scene {
  readonly id: CustomerId;
  readonly words: Wording;
  readonly texts: StaffTexts;
  readonly currency: Currency;
  readonly extensions: Assortment["extensions"];
}

type Own = typeof OwnFees.Encoded;

/** A price in place of the one of the catalogue, if there is one. */
const FeesFields = <M, Whole extends object>(
  { currency, texts: { catalog, sales } }: Scene,
  fields: Fields.Fields<M, Whole>,
  cell: Form.Cell<Own | null, Whole>,
) => {
  const own = sales.sell;
  const { path, set, value } = cell;
  return [
    fields.checkbox(
      { path, value: value !== null, set: (isOwn) => set(isOwn ? { price: noNumber, setup: 0 } : null) },
      { label: own.ownPrice, hint: sales.agreedHint },
    ),
    ...(value === null
      ? []
      : [
          fields.amount(Form.at({ path, set, value }, "price"), currency, { label: sales.price }),
          fields.amount(Form.at({ path, set, value }, "setup"), currency, { label: catalog.prices.setupFee }),
        ]),
  ];
};

/** The cycles that a product can be sold in: those with a price in the catalogue, or any at another price. */
const cyclesOf = (
  { format, messages: { common, vocabulary } }: Wording,
  { offers }: SellableProduct,
  hasOwnPrice: boolean,
) => {
  const priceIn = Record.fromEntries(Array.map(offers, ({ cycle, price }) => [cycle, price]));
  const named = (cycle: Cycle) =>
    Option.match(Record.get(priceIn, cycle), {
      onNone: () => vocabulary.cycle[cycle],
      onSome: (price) => common.change.priced(vocabulary.cycle[cycle], format.money(price)),
    });
  return hasOwnPrice
    ? Array.map(Recurring.literals, (value) => ({ value, label: named(value) }))
    : Array.map(offers, ({ cycle: value }) => ({ value, label: named(value) }));
};

export const productName = ({ translate }: Wording, { sales }: StaffTexts, product: SellableProduct) => {
  const { group, isHidden, name } = product;
  const whole = group === null ? translate(name) : sales.named(translate(group), translate(name));
  return isHidden ? sales.sell.hidden(whole) : whole;
};

/** The field that adds a product or a bundle: one types a part of its name or its group, and takes it. */
export const AddProduct = <M, Whole extends object>(
  { texts, words }: Scene,
  fields: Fields.Fields<M, Whole>,
  whole: Whole,
  { bundles, products }: Pick<Assortment, "bundles" | "products">,
  isDemanded: boolean,
  adding: {
    readonly product: (product: SellableProduct) => Whole;
    readonly bundle: (bundle: SellableBundle) => Whole;
  },
) => {
  const { sell } = texts.sales;
  const offered = [
    ...Array.map(products, (product) => ({
      value: product.id,
      label: productName(words, texts, product),
      add: () => adding.product(product),
    })),
    ...Array.map(bundles, (bundle) => ({
      value: bundle.id,
      label: texts.sales.named(texts.titles.Bundles, words.translate(bundle.name)),
      add: () => adding.bundle(bundle),
    })),
  ];
  const cell: Form.Cell<string, Whole> = {
    path: "products.add",
    value: "",
    set: (id) =>
      Option.match(
        Array.findFirst(offered, ({ value }) => value === id),
        { onNone: () => whole, onSome: ({ add }) => add() },
      ),
  };
  const { contains } = makeComboboxFilter(words.language);
  const sought = Array.filter(String.split(/\s+/)(fields.looking(cell)), String.isNonEmpty);
  return fields.lookup(cell, {
    label: Array.isReadonlyArrayEmpty(bundles) ? sell.addProduct : sell.addAny,
    isDemanded,
    found: pipe(
      offered,
      Array.filter(({ label }) => Array.every(sought, (part) => contains(label, part))),
      Array.map(Struct.pick(["label", "value"])),
    ),
    empty: words.messages.common.notFound,
  });
};

/** How many of an add-on are wanted, which is one or none of most. */
export const AddonField = <M, Whole extends object>(
  fields: Fields.Fields<M, Whole>,
  quantity: Form.Cell<number, Whole>,
  { label, quantities }: { readonly label: string; readonly quantities: Quantities },
) =>
  quantities === "one"
    ? fields.checkbox(
        { path: quantity.path, value: quantity.value > 0, set: (isOn) => quantity.set(isOn ? 1 : 0) },
        { label },
      )
    : fields.integer(quantity, { label });

/** Of which bundle something is a part. */
const PartOf = <M>(h: Html.H<M>, { texts, words }: Scene, { name }: Pick<SellableBundle, "name">) =>
  h.p.class("faint small").children(texts.sales.sell.partOf(words.translate(name)));

const isOffered = ({ offers }: SellableProduct, wanted: Cycle) => Array.some(offers, ({ cycle }) => cycle === wanted);

export const ProductFields = <M, Whole extends object>(
  h: Html.H<M>,
  scene: Scene,
  fields: Fields.Fields<M, Whole>,
  item: Form.Cell<WrittenItem, Whole>,
  { bundles, products }: Pick<Assortment, "bundles" | "products">,
) => {
  const { id, texts, words } = scene;
  const { common, document } = words.messages;
  const { sales, titles } = texts;
  const { value } = item;
  const { bundled, cycle, extras, given, productId } = value;
  const product = Array.findFirst(products, (each) => each.id === productId);
  const settings = Form.at(item, "settings");
  const fees = Form.at(item, "fees");
  const part = Option.getOrNull(partIn(bundles, bundled));
  /** What the bundle has chosen already, and nobody can choose otherwise. */
  const fixed = part !== null && part.content._tag === "Product" ? part.content : null;

  const chosen = ({ addons, options }: Choosable) => {
    // Nothing is written as long as nobody has changed anything.
    const complete = { ...settings, value: { ...settingsOf(options, given), ...settings.value } };
    const openOptions = Array.filter(
      options,
      ({ values }) =>
        !Array.some(values, ({ id: each }) => Array.some(fixed?.choices ?? [], (one) => one.value === each)),
    );
    const openAddons = Array.filter(
      addons,
      (addon) => !Array.some(fixed?.addons ?? [], (one) => one.productId === addon.id),
    );
    return h.div.class("stack").children(
      ...Array.map(openOptions, (option) =>
        h.div.key(option.id).children(ChoiceField(words, fields, complete, [], option)),
      ),
      ...Array.map(openAddons, ({ id: addonId, name, price, quantities }) => {
        const extra: Form.Cell<(typeof extras)[string], Whole> = {
          path: `${item.path}.extras.${addonId}`,
          value: extras[addonId] ?? { quantity: 0, fees: null },
          set: (next) => item.set({ ...value, extras: { ...extras, [addonId]: next } }),
        };
        const quantity = Form.at(extra, "quantity");
        const label =
          price === null
            ? words.translate(name)
            : common.change.priced(words.translate(name), words.format.money(price));
        return h.div
          .key(addonId)
          .class("stack")
          .children(
            AddonField(fields, quantity, { label, quantities }),
            ...(quantity.value > 0 ? FeesFields(scene, fields, Form.at(extra, "fees")) : []),
          );
      }),
    );
  };

  return h.div.class("stack").children(
    ...Option.match(product, {
      onNone: () => [],
      onSome: (found) => [
        h.div(h.strong(productName(words, texts, found)), part !== null && PartOf(h, scene, part)),
        found.payType === "recurring" &&
          (fixed === null || fixed.cycle === null) &&
          fields.select(Form.at(item, "cycle"), {
            label: sales.service.cycle,
            options: cyclesOf(words, found, fees.value !== null),
          }),
        found.quantities !== "one" &&
          fixed === null &&
          fields.integer(Form.at(item, "quantity"), { label: document.quantity }),
        fields.optionalText(Form.at(item, "domain"), { label: titles.Domain, isDemanded: found.needsName }),
        // A part of a bundle costs what the bundle says.
        ...(found.payType === "free" || fixed !== null
          ? []
          : FeesFields(scene, fields, {
              ...fees,
              // Without another price it needs a cycle that the catalogue has one for.
              set: (next) =>
                item.set({
                  ...value,
                  fees: next,
                  cycle: next === null && !isOffered(found, cycle) ? usual(found).cycle : cycle,
                }),
            })),
        ChosenProduct(h, {
          props: { id, productId: found.id, cycle },
          view: ({ choosable }) => Loaded(h, words, choosable, chosen),
        }),
      ],
    }),
  );
};

type OwnDomain = typeof OwnDomainFees.Encoded;
type WrittenDomain = Written["domains"][number];

/** What the registry of a name asks, if its extension is sold. */
const askedFor = (extensions: Scene["extensions"], name: string): ReadonlyArray<AskedField> =>
  pipe(
    Schema.decodeOption(HostName)(name),
    Option.flatMap(extensionOf),
    Option.flatMap((wanted) => Array.findFirst(extensions, ({ extension }) => extension === wanted)),
    Option.match({ onNone: () => [], onSome: ({ fields }) => fields }),
  );

export const SoldDomainFields = <M, Whole extends object>(
  h: Html.H<M>,
  scene: Scene,
  fields: Fields.Fields<M, Whole>,
  domain: Form.Cell<WrittenDomain, Whole>,
  bundles: ReadonlyArray<SellableBundle>,
) => {
  const {
    currency,
    extensions,
    texts: { sales, titles },
    words,
  } = scene;
  const part = Option.getOrNull(partIn(bundles, domain.value.bundled));
  const fixed = part !== null && part.content._tag === "Domain" ? part.content : null;
  const kinds = fixed === null || Array.isReadonlyArrayEmpty(fixed.kinds) ? DomainKind.literals : fixed.kinds;
  const { messages } = words;
  const own = sales.sell;
  const { path, set, value: fees } = Form.at(domain, "fees");
  const blankFees: OwnDomain = { first: noNumber, renewal: noNumber };
  return h.div.class("stack").children(
    part !== null && PartOf(h, scene, part),
    fields.text(
      {
        ...Form.at(domain, "name"),
        // Another registry may ask something else, and nothing that it asks as well has to be filled in again.
        set: (name) =>
          domain.set({
            ...domain.value,
            name,
            questions: questionsWith(
              askedFor(extensions, name),
              Record.fromEntries(Array.map(domain.value.questions, ({ key, value }) => [key, value])),
            ),
          }),
      },
      {
        label: titles.Domain,
        hint:
          fixed === null || Array.isReadonlyArrayEmpty(fixed.extensions)
            ? undefined
            : words.format.list(fixed.extensions),
      },
    ),
    kinds.length > 1 &&
      fields.select(Form.at(domain, "kind"), {
        label: sales.order.kind,
        options: Array.map(kinds, (value) => ({ value, label: messages.vocabulary.domainKind[value] })),
      }),
    (fixed === null || fixed.years === null) && fields.integer(Form.at(domain, "years"), { label: own.years }),
    domain.value.kind === "transfer" &&
      fields.optionalText(Form.at(domain, "authCode"), { label: sales.domain.authCode }),
    // What the extension does not offer is refused when the price is asked.
    fields.checks(Form.at(domain, "extras"), {
      label: sales.domain.extras,
      options: pipe(
        DomainExtra.literals,
        Array.filter((extra) => !Array.contains(fixed?.extras ?? [], extra)),
        Array.map((value) => ({ value, label: messages.vocabulary.domainExtra[value] })),
      ),
    }),
    Option.exists(Schema.decodeOption(HostName)(domain.value.name), isInternational) &&
      domain.value.kind === "register" &&
      fields.optionalSelect(Form.at(domain, "language"), {
        label: messages.registry.nameLanguage,
        none: sales.domain.noLanguage,
        options: nameLanguages(words),
      }),
    ...QuestionFields(h, words, fields, Form.at(domain, "questions"), askedFor(extensions, domain.value.name)),
    fixed === null &&
      fields.checkbox(
        { path, value: fees !== null, set: (isOwn) => set(isOwn ? blankFees : null) },
        { label: own.ownPrice, hint: sales.agreedHint },
      ),
    fees !== null && fields.amount(Form.at({ path, set, value: fees }, "first"), currency, { label: sales.first }),
    fees !== null &&
      fields.amount(Form.at({ path, set, value: fees }, "renewal"), currency, { label: own.eachRenewal }),
  );
};

type WrittenReduction = typeof Reduction.Encoded;
type Off = Extract<WrittenReduction, { readonly _tag: "Own" }>["discount"];

/** A code, or a discount for this order alone. */
export const ReductionFields = <M, Whole extends object>(
  { currency, texts: { catalog, sales, titles } }: Scene,
  fields: Fields.Fields<M, Whole>,
  { path, set, value }: Form.Cell<WrittenReduction | null, Whole>,
  /** What is ordered. */
  {
    domains,
    products,
  }: {
    readonly domains: Written["domains"];
    readonly products: ReadonlyArray<{ readonly productId: string; readonly name: string }>;
  },
) => {
  const own = sales.sell;
  const { promotions } = catalog;
  const kinds = { none: own.noDiscount, Code: promotions.code, Own: own.ownDiscount };
  const blank = (kind: keyof typeof kinds): WrittenReduction | null =>
    kind === "none"
      ? null
      : kind === "Code"
        ? { _tag: "Code", code: "" }
        : {
            _tag: "Own",
            discount: { _tag: "Percent", rate: noNumber },
            recurring: false,
            renewals: null,
            products: [],
            domains: null,
          };
  const chosen = fields.select<keyof typeof kinds>(
    { path, value: value?._tag ?? "none", set: (kind) => set(blank(kind)) },
    {
      label: promotions.discount,
      options: Array.map(Struct.keys(kinds), (kind) => ({ value: kind, label: kinds[kind] })),
    },
  );
  if (value === null) return [chosen];
  if (value._tag === "Code")
    return [chosen, fields.text(Form.at({ path, set, value }, "code"), { label: promotions.code })];
  const { discount } = value;
  const range = rangeOf({ domains, products }, value);
  const put = (next: Off) => set({ ...value, discount: next });
  const offs: Readonly<Record<"Fixed" | "FreeSetup" | "Percent", Off>> = {
    Percent: { _tag: "Percent", rate: noNumber },
    Fixed: { _tag: "Fixed", amounts: { [currency.code]: noNumber } },
    FreeSetup: { _tag: "FreeSetup" },
  };
  return [
    chosen,
    fields.select<keyof typeof offs>(
      {
        path: `${path}.discount._tag`,
        value: discount._tag === "Override" ? "Fixed" : discount._tag,
        set: (tag) => put(offs[tag]),
      },
      {
        label: own.off,
        options: Array.map(Struct.keys(offs), (tag) => ({ value: tag, label: promotions.kinds[tag] })),
      },
    ),
    discount._tag === "Percent" &&
      fields.rate(
        { path: `${path}.discount.rate`, value: discount.rate, set: (rate) => put({ ...discount, rate }) },
        { label: promotions.rate },
      ),
    discount._tag === "Fixed" &&
      fields.amount(
        {
          path: `${path}.discount.amounts.${currency.code}`,
          value: discount.amounts[currency.code] ?? noNumber,
          set: (amount) => put({ ...discount, amounts: { [currency.code]: amount } }),
        },
        currency,
        { label: promotions.amount },
      ),
    products.length + domains.length > 1 &&
      fields.select(
        {
          path: `${path}.range`,
          value: range.domains === null ? (range.products[0] ?? "") : "domains",
          set: (chosenRange) =>
            set({
              ...value,
              products: Array.filter(
                Array.map(products, ({ productId }) => productId),
                (id) => id === chosenRange,
              ),
              ...(chosenRange === "domains"
                ? // What is agreed for the first years of a domain says nothing of its renewals.
                  { domains: { extensions: [], kinds: [], years: [] }, recurring: false, renewals: null }
                : { domains: null }),
            }),
        },
        {
          label: own.range,
          options: [
            { value: "", label: own.wholeOrder },
            ...Array.map(products, ({ name, productId }) => ({ value: productId, label: name })),
            ...(Array.isReadonlyArrayEmpty(domains) ? [] : [{ value: "domains", label: titles.Domains }]),
          ],
        },
      ),
    range.domains === null &&
      fields.checkbox(Form.at({ path, set, value }, "recurring"), {
        label: promotions.recurring,
      }),
    value.recurring &&
      fields.optionalInteger(Form.at({ path, set, value }, "renewals"), {
        label: promotions.renewals,
        hint: promotions.allRenewals,
      }),
  ];
};
