/** What a bundle costs whoever looks at it, with as little as possible chosen. */
import { inArray, type SQL } from "drizzle-orm";
import { Array, Effect, HashSet, Option, Order, pipe, Predicate, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { BundleContent, BundleTrial, BundleTrialResult } from "#domain/Bundles";
import type { BundledPart, CartDomain } from "#domain/Cart";
import * as Cycle from "#domain/Cycle";
import type { Fees } from "#domain/Discount";
import { exampleIn } from "#domain/DomainIdeas";
import { BundleId, type ProductGroupId } from "#domain/Ids";
import type { StoreBundleEntry } from "#domain/Store";
import type * as Tax from "#domain/Tax";
import { needsName } from "#domain/TemporaryAddress";
import { Slug } from "#domain/Text";
import { DomainKind } from "#domain/Vocabulary";

import * as BundlePrices from "./BundlePrices.ts";
import * as CartPricing from "./CartPricing.ts";
import * as Currencies from "./Currencies.ts";
import { bundles } from "./database/schema/index.ts";
import { Office } from "./Operation.ts";
import * as Pricing from "./Pricing.ts";
import { listed, shopperOf, textsFor, type Viewer } from "./Shoppers.ts";

/** What a bundle is known by that is not there yet. */
const nobodys = BundleId.make("00000000-0000-7000-8000-000000000000");

type Bundle = BundlePrices.Bundle;
type Of<Tag extends BundleContent["_tag"]> = Extract<BundleContent, { readonly _tag: Tag }>;

/** All that is needed to say what some bundles cost. */
const catalogueFor = Effect.fnUntraced(function* (found: ReadonlyArray<Bundle>, viewer: Viewer) {
  const contents = Array.flatMap(found, ({ parts }) => Array.map(parts, Struct.get("content")));
  return {
    products: yield* Pricing.findProducts(
      Array.dedupe(Array.flatMap(contents, (one) => (one._tag === "Product" ? [one.productId] : []))),
      viewer.currency,
    ),
    extensions: Array.some(contents, ({ _tag }) => _tag === "Domain") ? yield* Pricing.findExtensions(viewer) : [],
  };
});
type Catalogue = Effect.Success<ReturnType<typeof catalogueFor>>;

const productIn = ({ products }: Pick<Catalogue, "products">, { productId }: Of<"Product">) =>
  Array.findFirst(products, ({ id }) => id === productId);

/** A product in the cycle that the bundle says, or in the shortest one in which it is sold. */
const productFor = (content: Of<"Product">, { payType, prices }: Pricing.Product) =>
  pipe(
    Cycle.Cycle.literals,
    Array.findFirst(
      (cycle) => cycle === (content.cycle ?? cycle) && Option.isSome(Pricing.offerIn({ payType, prices }, cycle)),
    ),
    Option.map((cycle) => ({ ...Struct.pick(content, ["addons", "choices", "productId", "quantity"]), cycle })),
  );

/** The domain that costs least of those that a bundle has, under a name that nobody asks for. */
const domainFor = Effect.fnUntraced(function* (content: Of<"Domain">, extensions: Catalogue["extensions"]) {
  const kinds = Array.isReadonlyArrayEmpty(content.kinds) ? DomainKind.literals : content.kinds;
  const sold = yield* Effect.filter(
    Array.filter(
      extensions,
      ({ isOnSale, tld }) =>
        isOnSale && (Array.isReadonlyArrayEmpty(content.extensions) || Array.contains(content.extensions, tld)),
    ),
    (extension) =>
      Effect.map(Pricing.extrasAt(extension.registrar, extension), (offered) =>
        Array.every(content.extras, (extra) => Array.some(offered, (one) => one.extra === extra)),
      ),
  );
  const offers = Array.flatMap(sold, ({ prices, tld }) =>
    Array.flatMap(prices, ({ years, ...price }) =>
      Array.flatMap(kinds, (kind) => {
        const amount = price[kind];
        return amount === null || (content.years ?? years) !== years ? [] : [{ amount, kind, tld, years }];
      }),
    ),
  );
  return Array.isReadonlyArrayNonEmpty(offers)
    ? Option.some(
        pipe(
          Array.min(
            offers,
            Order.mapInput(Order.Number, ({ amount }: (typeof offers)[number]) => amount),
          ),
          ({ kind, tld, years }): CartDomain => ({
            name: exampleIn(tld),
            kind,
            years,
            authCode: null,
            extras: content.extras,
            nameservers: [],
            language: null,
          }),
        ),
      )
    : Option.none();
});

/** A cart with a bundle and nothing else, if each of its parts is sold. */
const cartWith = Effect.fnUntraced(function* (bundle: Bundle, catalogue: Catalogue) {
  const { id, parts } = bundle;
  const markOf = (part: number): BundledPart => ({ bundleId: id, set: "one", part });
  const domains = yield* Effect.forEach(parts, ({ content }, part) =>
    content._tag === "Domain"
      ? Effect.map(
          domainFor(content, catalogue.extensions),
          Option.map((domain) => [{ ...domain, bundled: markOf(part) }]),
        )
      : Effect.succeedSome([]),
  );
  return Option.flatMap(Option.all(domains), (each) => {
    const names = Array.flatten(each);
    const domain = names[0]?.name ?? null;
    return Option.map(
      Option.all(
        Array.map(parts, ({ content }, part) =>
          content._tag === "Product"
            ? Option.flatMap(productIn(catalogue, content), (product) =>
                Option.map(productFor(content, product), (wanted) => [
                  {
                    ...wanted,
                    parentId: null,
                    domain: needsName(product) && product.kind !== "server" ? domain : null,
                    bundled: markOf(part),
                  },
                ]),
              )
            : Option.some([]),
        ),
      ),
      (products): CartPricing.WantedCart => ({
        products: Array.flatten(products),
        domains: names,
        promotion: null,
        bundles: [bundle],
      }),
    );
  });
});

/** Whether a product can cost more than with what is chosen in a bundle: in another cycle, or with something that costs. */
const canCostMore = (content: Of<"Product">, { optionGroups, payType, prices }: Pricing.Product): boolean => {
  const given = HashSet.fromIterable(Array.map(content.choices, Struct.get("value")));
  return (
    (content.cycle === null && payType === "recurring" && prices.length > 1) ||
    Array.some(
      Array.flatMap(optionGroups, Struct.get("options")),
      ({ hidden, values }) =>
        !hidden &&
        !Array.some(values, ({ id }) => HashSet.has(given, id)) &&
        Array.some(
          values,
          (value) => !value.hidden && Array.some(value.prices, ({ price, setupFee }) => price + setupFee > 0),
        ),
    )
  );
};

/** What somebody pays at first for something, as the store lists it. */
const costFor = (fees: Fees, viewer: Viewer, what: Tax.Taxable) => {
  const { price, setup } = Pricing.charged(fees, viewer, what);
  return Amount.sum(listed(price, viewer, what), listed(setup, viewer, what));
};

/** Where something stands in a cart, which tells the parts of a bundle from each other. */
const placeOf = ({ _tag, index }: BundlePrices.HeldBundle["parts"][number]["of"]): string => `${_tag} ${index}`;

/** What each part of a bundle costs, by itself and with the others, if all of them are sold. */
const offerOf = Effect.fnUntraced(function* (bundle: Bundle, catalogue: Catalogue, viewer: Viewer) {
  const wanted = yield* cartWith(bundle, catalogue);
  if (Option.isNone(wanted)) return Option.none();
  // The store lists what the catalogue says, and the cart what a plugin makes of that.
  const { held } = yield* CartPricing.pricedBy(Pricing.nobody, wanted.value, viewer, CartPricing.nothingRenewed);
  return Option.map(Array.head(held), ({ parts: components }) => {
    const { sums } = bundle;
    return {
      taxed: Array.map(components, Struct.pick(["taxable", "taxClassId"])),
      // What belongs to a part stands beside it.
      parts: Array.map(
        Array.isReadonlyArrayNonEmpty(components)
          ? Array.groupWith(components, (one, other) => placeOf(one.of) === placeOf(other.of))
          : [],
        (together) => ({
          usual: Amount.sumAll(Array.map(together, ({ fees, ...what }) => costFor(fees, viewer, what))),
          price: Amount.sumAll(
            Array.map(together, ({ fees, off, ...what }) =>
              costFor(
                { price: Amount.subtract(fees.price, off.price), setup: Amount.subtract(fees.setup, off.setup) },
                viewer,
                what,
              ),
            ),
          ),
        }),
      ),
      isFrom: Array.some(bundle.parts, ({ content }) =>
        content._tag === "Domain"
          ? Predicate.isNull(sums) && (content.years === null || content.extensions.length !== 1)
          : Option.exists(productIn(catalogue, content), (product) => canCostMore(content, product)),
      ),
    };
  });
});

/** The bundles that are meant, each with what it costs. Nothing stands for that of one that nobody can order now. */
export const find = Effect.fn("BundleOffers.find")(function* (which: SQL | undefined, viewer: Viewer) {
  const { today } = yield* Office;
  const found = yield* BundlePrices.find(which);
  const catalogue = yield* catalogueFor(found, viewer);
  const offered = yield* Effect.forEach(found, (bundle) =>
    Effect.map(
      BundlePrices.isOffered(bundle, viewer, today) ? offerOf(bundle, catalogue, viewer) : Effect.succeedNone,
      (offer) => ({
        ...bundle,
        /** How the taxes of what is in it go. */
        taxed: Option.match(offer, { onNone: () => [], onSome: Struct.get("taxed") }),
        offer: Option.getOrNull(
          Option.map(offer, ({ isFrom, parts }) => ({
            isFrom,
            usual: Amount.sumAll(Array.map(parts, Struct.get("usual"))),
            price: Amount.sumAll(Array.map(parts, Struct.get("price"))),
          })),
        ),
      }),
    ),
  );
  return { bundles: offered, products: catalogue.products };
});

/** What a bundle would cost while it is still put together, in each currency in which all of its parts are sold. */
export const tried = Effect.fn("BundleOffers.tried")(function* ({ parts, sums }: BundleTrial) {
  const { settings } = yield* Office;
  const bundle: Bundle = {
    id: nobodys,
    slug: Slug.make("trial"),
    name: {},
    description: {},
    groupId: null,
    parts,
    sums,
    recurring: false,
    startsOn: null,
    endsOn: null,
    maxUses: null,
    isStopped: false,
    uses: 0,
  };
  const results = yield* Effect.forEach(yield* Currencies.list, ({ code }) =>
    Effect.gen(function* () {
      const { buyer, currency } = yield* shopperOf({ customerId: null, language: settings.language, currency: code });
      // What is said in other currencies alone costs nothing less in this one.
      if (!BundlePrices.isPriced(bundle, buyer)) return Option.none();
      const offer = yield* offerOf(bundle, yield* catalogueFor([bundle], buyer), buyer);
      return Option.map(offer, (each) => ({ ...each, currency }));
    }),
  );
  return Array.getSomes(results) satisfies BundleTrialResult;
});

/** The bundles that sections of the store offer, by the section. */
export const inGroups = Effect.fn("BundleOffers.inGroups")(function* (
  ids: ReadonlyArray<ProductGroupId>,
  viewer: Viewer,
) {
  const textOf = textsFor(viewer);
  const { bundles: found, products } = yield* find(inArray(bundles.groupId, ids), viewer);
  const entriesOf = (id: ProductGroupId): ReadonlyArray<StoreBundleEntry> =>
    Array.flatMap(found, ({ groupId, offer, parts, ...bundle }) =>
      groupId === id && offer !== null
        ? [
            {
              ...Struct.pick(bundle, ["id", "slug"]),
              name: textOf(bundle.name),
              description: textOf(bundle.description),
              ...offer,
              contents: Array.map(parts, ({ content }) =>
                content._tag === "Domain"
                  ? null
                  : pipe(
                      Array.findFirst(products, (product) => product.id === content.productId),
                      Option.match({ onNone: () => null, onSome: ({ name }) => textOf(name) }),
                    ),
              ),
            },
          ]
        : [],
    );
  return { entriesOf, taxed: Array.flatMap(found, Struct.get("taxed")) };
});
