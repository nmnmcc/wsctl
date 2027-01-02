/** Products and domains that are sold together at a price of their own, as staff put them together. */
import { Array, Option, Predicate, Schema, Struct } from "effect";

import { Price } from "./Amount.ts";
import { CartAddon, type CartDomain, type CartProduct, extrasOf, mostParts, Quantity, Years } from "./Cart.ts";
import { Choices } from "./Choice.ts";
import { Cycle } from "./Cycle.ts";
import { Amounts, Discount } from "./Discount.ts";
import { BundleId, ProductGroupId, ProductId } from "./Ids.ts";
import { Currency } from "./Money.ts";
import { inParts, Page } from "./Page.ts";
import { fitting } from "./Problem.ts";
import { DomainsInPromotion, isInOrder, PromotionInput, PromotionStanding, PromotionUse } from "./Promotions.ts";
import { ProductName } from "./Reference.ts";
import { ChosenOption } from "./Services.ts";
import { extensionOf, OptionalLine, Slug } from "./Text.ts";
import { TranslatedLine, TranslatedNotes } from "./Translated.ts";
import { DomainExtra, DomainKind } from "./Vocabulary.ts";

/** What a part of a bundle is, and what of it is chosen already. Customers choose the rest. */
export const BundleContent = Schema.TaggedUnion({
  Product: {
    productId: ProductId,
    /** How often it is paid. Nothing if that is for the customer to choose. */
    cycle: Schema.NullOr(Cycle),
    quantity: Quantity,
    /** What is chosen for its options. An option without a choice is for the customer. */
    choices: Choices,
    /** The add-ons that come with it. Customers can order others besides, which cost what they always do. */
    addons: extrasOf(CartAddon),
  },
  /** A domain, which the customer chooses. Where an extension or a way to come by it is listed, only those can be had. */
  Domain: {
    extensions: DomainsInPromotion.fields.extensions,
    kinds: Schema.UniqueArray(DomainKind),
    /** For how many years it is ordered. Nothing if that is for the customer to choose. */
    years: Schema.NullOr(Years),
    /** What it has beside its name. */
    extras: Schema.UniqueArray(DomainExtra),
  },
});
export type BundleContent = typeof BundleContent.Type;

/** Whether the customer chooses for how long it is paid at once, so that one amount cannot say what it costs. */
const isOpen = BundleContent.match({
  Product: ({ cycle }) => Predicate.isNull(cycle),
  Domain: ({ years }) => Predicate.isNull(years),
});

export const BundlePart = Schema.Struct({
  content: BundleContent,
  /** What is taken off the price of this part. An amount is for a term that is chosen already. */
  discount: Schema.NullOr(Discount),
}).check(
  fitting(
    "discount",
    "fixed_term",
    ({ content, discount }: { readonly content: BundleContent; readonly discount: Discount | null }) =>
      discount === null || !("amounts" in discount) || !isOpen(content),
  ),
);
export type BundlePart = typeof BundlePart.Type;

const { endsOn, maxUses, startsOn } = PromotionInput.fields;

/** A sum is divided over parts whose terms are chosen already, and nothing else is taken off them. */
const isDivisible = fitting(
  "sums",
  "fixed_term",
  ({ parts, sums }: { readonly parts: ReadonlyArray<BundlePart>; readonly sums: typeof Amounts.Type | null }) =>
    sums === null || Array.every(parts, ({ content, discount }) => discount === null && !isOpen(content)),
);

/** A bundle as staff put it together. */
export const BundleInput = Schema.Struct({
  name: TranslatedLine,
  /** What its address in the store ends with. */
  slug: Slug,
  description: TranslatedNotes,
  /** The section of the store in which it is offered. Without one, only those find it who have its address. */
  groupId: Schema.NullOr(ProductGroupId),
  parts: Schema.Array(BundlePart).check(Schema.isMinLength(2), Schema.isMaxLength(mostParts)),
  /**
   * What all parts together cost in each currency, setup fees included. It is divided over them in proportion to what each
   * costs by itself, so that taxes and renewals go by the part. Without it, each part says what it costs less.
   */
  sums: Schema.NullOr(Amounts),
  /** Whether renewals cost as much less as the first payment. */
  recurring: Schema.Boolean,
  startsOn,
  endsOn,
  /** How often it can be ordered. */
  maxUses,
}).check(isInOrder, isDivisible);
export type BundleInput = typeof BundleInput.Type;

/** How a bundle stands: how often it was ordered, and whether it still can be. */
const standing = {
  id: BundleId,
  standing: PromotionStanding,
  /** How often it was sold with the orders that stand. */
  uses: Schema.Int,
};

export const BundleView = Schema.Struct({
  ...BundleInput.fields,
  ...standing,
  /** The name of its section. */
  group: Schema.NullOr(TranslatedLine),
  /** What each part has by name, in the order of the parts. A domain has nothing here. */
  contents: Schema.Array(
    Schema.NullOr(
      Schema.Struct({
        product: ProductName,
        options: Schema.Array(ChosenOption),
        addons: Schema.Array(Schema.Struct({ product: ProductName, quantity: Quantity })),
      }),
    ),
  ),
});
export type BundleView = typeof BundleView.Type;

/** A line in the list of bundles. */
export const BundleEntry = Schema.Struct({
  ...Struct.pick(BundleInput.fields, ["endsOn", "maxUses", "name", "slug", "startsOn", "sums"]),
  ...standing,
  /** The section in which it is offered. */
  group: Schema.NullOr(TranslatedLine),
  /** The names of its products, and nothing for each domain. */
  parts: Schema.Array(Schema.NullOr(TranslatedLine)),
});
export type BundleEntry = typeof BundleEntry.Type;

export const BundleFilter = Schema.Struct({
  /** Part of a name or an address. */
  search: Schema.optionalKey(OptionalLine),
  ...inParts(BundleId),
});
export type BundleFilter = typeof BundleFilter.Type;

export const Bundles = Page(BundleEntry);
export type Bundles = typeof Bundles.Type;

/** What came of a bundle: when it was ordered, and what those orders brought in, with all that is in them. */
export const BundleUse = Schema.Struct(Struct.pick(PromotionUse.fields, ["income", "off", "sold", "span"]));
export type BundleUse = typeof BundleUse.Type;

/** What decides the price of a bundle, while somebody still puts it together. */
export const BundleTrial = Schema.Struct(Struct.pick(BundleInput.fields, ["parts", "sums"])).check(isDivisible);
export type BundleTrial = typeof BundleTrial.Type;

/** What a bundle costs in each currency in which all of its parts are sold, with as little as possible chosen. */
export const BundleTrialResult = Schema.Array(
  Schema.Struct({
    currency: Currency,
    /** Whether customers can choose something that costs more. */
    isFrom: Schema.Boolean,
    /** What each part costs at first by itself and in the bundle, setup fees included, in the order of the parts. */
    parts: Schema.Array(Schema.Struct({ usual: Price, price: Price })),
  }),
);
export type BundleTrialResult = typeof BundleTrialResult.Type;

export const BundleStop = Schema.Struct({ isStopped: Schema.Boolean });
export type BundleStop = typeof BundleStop.Type;

/** Whether a product is as a part of a bundle has it. What the part leaves open can be anything. */
export const isProductOf = (
  { addons, choices, cycle, productId, quantity }: typeof BundleContent.cases.Product.Type,
  chosen: Pick<CartProduct, "addons" | "choices" | "cycle" | "productId" | "quantity">,
): boolean =>
  chosen.productId === productId &&
  chosen.quantity === quantity &&
  (cycle === null || chosen.cycle === cycle) &&
  Array.every(choices, (wanted) =>
    Array.some(chosen.choices, (one) => one.value === wanted.value && one.quantity === wanted.quantity),
  ) &&
  Array.every(addons, (wanted) =>
    Array.some(chosen.addons, (one) => one.productId === wanted.productId && one.quantity === wanted.quantity),
  );

/** The same for a domain. */
export const isDomainOf = (
  { extensions, extras, kinds, years }: typeof BundleContent.cases.Domain.Type,
  chosen: Pick<CartDomain, "extras" | "kind" | "name" | "years">,
): boolean =>
  (extensions.length === 0 || Option.exists(extensionOf(chosen.name), (one) => Array.contains(extensions, one))) &&
  (kinds.length === 0 || Array.contains(kinds, chosen.kind)) &&
  (years === null || chosen.years === years) &&
  Array.every(extras, (extra) => Array.contains(chosen.extras, extra));
