/** What everything that is new in a cart costs, with what a promotion and bundles take off it. */
import { Array, Effect, Number, pipe, Predicate, Result, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type * as CalendarDate from "#domain/CalendarDate";
import type { CartAddon } from "#domain/Cart";
import type * as Cycle from "#domain/Cycle";
import type { Adjustment } from "#domain/Decisions";
import type { Rule } from "#domain/Errors";
import type { ProductId } from "#domain/Ids";
import type { PromotionCode } from "#domain/Promotions";
import * as Tax from "#domain/Tax";
import { extensionOf, type HostName } from "#domain/Text";
import { isForWebsites } from "#domain/Vocabulary";

import * as Assessing from "./Assessing.ts";
import * as BundlePrices from "./BundlePrices.ts";
import * as HostedDomains from "./HostedDomains.ts";
import type { Content } from "./Invoices.ts";
import { refuse } from "./Ledger.ts";
import type { Item, Matters } from "./modules/Decider.ts";
import { inPart, Office } from "./Operation.ts";
import * as Pricing from "./Pricing.ts";
import * as Stock from "./Stock.ts";
import * as TemporaryAddresses from "./TemporaryAddresses.ts";
import type { Wording } from "./Wording.ts";

/** What somebody wants to have, at the prices of the catalogue or at others. */
export interface WantedCart {
  readonly products: ReadonlyArray<Pricing.WantedProduct>;
  readonly domains: ReadonlyArray<Pricing.WantedDomain>;
  /** A code, or a promotion for nobody else. */
  readonly promotion: Pricing.Promotion | PromotionCode | null;
  /** Since when they want it, if that was before today. A code or a bundle that has ended since is still good. */
  readonly since?: CalendarDate.CalendarDate;
  /** The bundles that its parts name, if they are known already and count in any case. */
  readonly bundles?: ReadonlyArray<BundlePrices.Bundle>;
  /** What its bundles took off when that was agreed. */
  readonly held?: ReadonlyArray<BundlePrices.HeldBundle>;
  /** What is added to it or taken off, if that is decided already. */
  readonly adjustments?: ReadonlyArray<Adjustment>;
}

/** How many of a product there are among some. */
const countIn = (items: ReadonlyArray<Stock.Counted>, id: ProductId) =>
  Number.sumAll(
    Array.map(
      Array.filter(items, ({ productId }) => productId === id),
      Struct.get("quantity"),
    ),
  );

/** The services that come of an entry, in the order in which they are recorded: each of them with its add-ons. */
export const servicesOf = (item: Pricing.PricedItem): ReadonlyArray<Pricing.PricedService> =>
  Array.flatten(Array.replicate([item, ...item.addons], item.services));

/** Something in a cart that a share of an adjustment is for, with what it costs at first. */
export interface Place extends Tax.Line {
  readonly name: string;
  readonly period: Cycle.Period | undefined;
}

/** What is said of a share of an adjustment. */
export type Share = Content & { readonly kind: "adjustment" };

/**
 * Divides what is added to a cart or taken off it among the things in it, by what each costs at first, and gives each its
 * own. So each share has the tax of what it is for, and whoever gives one thing back gets back what was paid for that.
 * Nothing comes to less than nothing, as long as no more is taken off than all of it costs.
 */
export const shared = (
  adjustments: ReadonlyArray<Adjustment>,
  places: ReadonlyArray<Place>,
  { messages, translate }: Pick<Wording, "messages" | "translate">,
): ReadonlyArray<ReadonlyArray<Share>> =>
  Array.reduce(
    adjustments,
    Array.map(places, (): ReadonlyArray<Share> => []),
    (before, { amount: whole, reason }) => {
      const costs = Array.zipWith(places, before, ({ amount }, own) =>
        Amount.sumAll([amount, ...Array.map(own, Struct.get("amount"))]),
      );
      const isFree = Array.every(costs, (cost) => cost === 0);
      // What is added to things that cost nothing is divided equally.
      const parts = Amount.allocate(whole, isFree ? Array.map(costs, () => 1) : costs);
      return Array.map(
        Array.zip(Array.zip(places, before), parts),
        ([[{ name, period, taxable, taxClassId }, own], amount]) => {
          if (amount === 0) return own;
          const description = messages.invoice.adjustment(translate(reason), name);
          return [...own, { kind: "adjustment", description, amount, taxable, taxClassId, period } as const];
        },
      );
    },
  );

/** What plugins are told of a cart, whose parts have their prices already. */
const matterOf = (
  {
    domains,
    places,
    products,
    promotion,
  }: {
    readonly products: ReadonlyArray<Pricing.PricedItem>;
    readonly domains: ReadonlyArray<Pricing.PricedDomain>;
    readonly places: ReadonlyArray<Place>;
    readonly promotion: Pricing.Promotion | undefined;
  },
  { taxes: { inclusive } }: Pricing.Buyer,
): Matters["Cart"] => ({
  items: [
    ...Array.flatMap(products, (item) =>
      Array.map([item, ...item.addons], ({ firstAmount, product, quantity }): Item => ({
        _tag: "Product",
        product: product.id,
        quantity: quantity * item.services,
        amount: Amount.times(firstAmount, item.services),
      })),
    ),
    ...Array.map(domains, ({ extras, firstAmount, item: { name, years } }): Item => ({
      _tag: "Domain",
      name,
      years,
      amount: Amount.sumAll([firstAmount, ...Array.map(extras, ({ line }) => line.amount)]),
    })),
  ],
  sum: sumOf(places),
  inclusive,
  promotion: promotion?.code ?? null,
});

/** What lowers the price of an entry of a cart, by its place in that. */
interface Reducing {
  readonly ofProduct: (index: number) => Pricing.Reducing;
  readonly ofDomain: (index: number) => Pricing.ReducingDomain;
}

const byNothing: Reducing = { ofProduct: () => () => undefined, ofDomain: () => () => undefined };

/** What a cart renews, as it is billed. */
export interface Renewed {
  readonly lines: ReadonlyArray<Tax.Line>;
  /** What a promotion took off all of it. */
  readonly off: Amount.Amount;
}

/** Says what the renewals of a cart cost with a promotion, or without one. */
export type Renewing<A extends Renewed> = (promotion?: Pricing.Promotion) => A;

export const nothingRenewed: Renewing<Renewed> = () => ({ lines: [], off: Amount.zero });

/** What everything new in a cart costs at first: the services in the order in which they are recorded, then each domain and its extras. */
const placesOf = (
  services: ReadonlyArray<Pricing.PricedService>,
  domains: ReadonlyArray<Pricing.PricedDomain>,
  { translate, format }: Wording,
): ReadonlyArray<Place> => [
  ...Array.map(services, ({ firstAmount, period, product }) => ({
    name: translate(product.name),
    amount: firstAmount,
    ...Struct.pick(product, ["taxable", "taxClassId"]),
    period,
  })),
  ...Array.flatMap(domains, ({ extras, item, line }) => {
    const name = format.host(item.name);
    return Array.map([line, ...Array.map(extras, Struct.get("line"))], (one): Place => ({ ...one, name }));
  }),
];

const sumOf = (lines: ReadonlyArray<Tax.Line>) => Amount.sumAll(Array.map(lines, Struct.get("amount")));

/**
 * Prices what is new in a cart, as far as it can be ordered, and adds its lines to those for what is renewed. Whatever cannot
 * be ordered says why.
 *
 * What a plugin decides about a product or a domain takes the place of what the catalogue says. A bundle, or else a promotion,
 * comes off that, and then the discount of the customer's group. What plugins make of the whole cart comes last.
 * The taxes are another question, as a service may be asked for them.
 */
export const pricedBy = Effect.fn("CartPricing.pricedBy")(function* <A extends Renewed>(
  deciders: Pricing.Deciders,
  given: WantedCart,
  buyer: Pricing.Buyer,
  renewing: Renewing<A>,
) {
  const { today } = yield* Office;
  const on = given.since ?? today;
  const all = Array.flatMap(given.products, (item) => [item, ...item.addons]);
  const found = yield* Pricing.findProducts(Array.map(all, Struct.get("productId")), buyer.currency);
  const kept = yield* Stock.keptBy(Array.flatMap(given.products, ({ waitId }) => Array.fromNullishOr(waitId)));
  const countsOf = (id: ProductId) => ({ wanted: countIn(all, id), kept: countIn(kept, id) });
  const names = Array.flatMap(given.products, ({ domain }) => Array.fromNullishOr(domain));
  const isNamable = yield* TemporaryAddresses.among(names);
  const whyNotHosted = yield* HostedDomains.among(names, buyer);
  const isWebsiteFor =
    (name: HostName) =>
    ({ domain, parentId, productId }: Pricing.WantedProduct) =>
      domain === name &&
      Predicate.isNull(parentId) &&
      Array.some(found, ({ id, kind }) => id === productId && isForWebsites(kind));
  const hindranceAt =
    (index: number) =>
    (product: Pricing.Product, domain: HostName, services: number): Rule | null =>
      isNamable(product, domain)
        ? whyNotHosted({
            kind: product.kind,
            domain,
            isAgain: services > 1 || Array.some(Array.take(given.products, index), isWebsiteFor(domain)),
          })
        : "services_address_taken";
  const extensions = yield* Pricing.findExtensions(
    buyer,
    Array.getSomes(Array.map(given.domains, ({ name }) => extensionOf(name))),
  );
  const premiums = yield* Pricing.premiumsOf(given.domains, buyer);
  const eachBy = Effect.fnUntraced(function* ({ ofDomain, ofProduct }: Reducing) {
    const products = yield* Effect.forEach(given.products, (item, index) =>
      Pricing.pricedItem(item, found, countsOf, hindranceAt(index), buyer, ofProduct(index), deciders).pipe(
        Pricing.judged(`products.${index}`),
      ),
    );
    const domains = yield* Effect.forEach(given.domains, (item, index) =>
      Pricing.pricedDomain(
        extensions,
        premiums,
        item,
        buyer,
        ofDomain(index),
        Array.getSuccesses(products),
        deciders,
        given.domains.length,
      ).pipe(Pricing.judged(`domains.${index}`)),
    );
    return { products, domains };
  });
  const sets = given.held === undefined ? BundlePrices.setsIn(given) : [];
  // A bundle divides its price by what each part costs otherwise.
  const bundles = Array.isReadonlyArrayEmpty(sets)
    ? []
    : yield* Effect.flatMap(eachBy(byNothing), ({ domains, products }) =>
        BundlePrices.priced(sets, { domains, products: Array.zip(given.products, products) }, buyer, {
          on,
          known: given.bundles,
          deciders,
          togetherOf: (id) => countsOf(id).wanted,
        }),
      );
  const held = given.held ?? BundlePrices.standingIn(bundles);
  // Whoever has the price of a bundle gets nothing else off its parts.
  const eachWith = (promotion?: Pricing.Promotion) =>
    eachBy(
      BundlePrices.reducing(held, buyer, {
        ofProduct: Pricing.byPromotion(promotion, buyer),
        ofDomain: Pricing.domainByPromotion(promotion, buyer),
      }),
    );
  const meeting = Effect.fnUntraced(function* (promotion: Pricing.Promotion) {
    if (promotion.subject._tag === "Changes") return yield* refuse("promotion_for_changes");
    // What everything costs without it matters to few of them.
    const before = Predicate.isNull(promotion.minimum) ? undefined : yield* eachWith();
    yield* Pricing.requireContents(promotion, buyer, {
      products: Array.map(all, Struct.get("productId")),
      sum:
        before === undefined
          ? Amount.zero
          : Amount.sum(
              sumOf(
                placesOf(
                  Array.flatMap(Array.getSuccesses(before.products), servicesOf),
                  Array.getSuccesses(before.domains),
                  buyer.wording,
                ),
              ),
              sumOf(renewing().lines),
            ),
    });
    return promotion;
  });
  const usable = yield* Effect.gen(function* () {
    const promotion = Predicate.isString(given.promotion)
      ? yield* Pricing.usablePromotion(given.promotion, buyer, on)
      : (given.promotion ?? undefined);
    return promotion === undefined ? undefined : yield* meeting(promotion);
  }).pipe(Pricing.judged("promotion"));
  const promotion = Result.getOrUndefined(usable);
  const renewed = renewing(promotion);
  const { domains: eachDomain, products: eachProduct } = yield* eachWith(promotion);
  const products = Array.getSuccesses(eachProduct);
  const domains = Array.getSuccesses(eachDomain);
  const services = Array.flatMap(products, servicesOf);
  const isUsed =
    renewed.off > 0 ||
    Array.some(
      [...services, ...domains],
      ({ firstDiscount, reduction }) => firstDiscount > 0 && reduction?.bundle === null,
    );
  const unused = Effect.gen(function* () {
    if (promotion === undefined || isUsed) return usable;
    const isInBundle =
      Array.some(
        services,
        ({ cycle, product, reduction }) =>
          Predicate.isNotNullish(reduction?.bundle) && Pricing.covers(promotion, product, cycle),
      ) ||
      Array.some(
        domains,
        ({ item, reduction, tld }) =>
          Predicate.isNotNullish(reduction?.bundle) && Pricing.namesDomain(promotion, item, tld.tld),
      );
    // Of what it is for, there may be something in another cycle.
    const isNamed = Array.some(found, (product) => Pricing.names(promotion, product));
    const others = promotion.subject._tag === "Domains" ? "promotion_other_domains" : "promotion_other_products";
    return yield* refuse(isInBundle ? "promotion_in_bundle" : isNamed ? "promotion_other_cycle" : others).pipe(
      Pricing.judged("promotion"),
    );
  });
  const places = placesOf(services, domains, buyer.wording);
  // They decide about what is left once every part has its price, whatever has lowered that.
  const adjustments =
    given.adjustments ??
    (Array.isReadonlyArrayEmpty(places)
      ? []
      : yield* deciders.cart(matterOf({ products, domains, places, promotion }, buyer)));
  const shares = shared(adjustments, places, buyer.wording);
  const lines = [
    ...Array.flatMap(services, Struct.get("lines")),
    ...Array.flatMap(domains, ({ extras, line }) => [line, ...Array.map(extras, Struct.get("line"))]),
    ...Array.flatten(shares),
    ...renewed.lines,
  ];
  return {
    adjustments,
    /** What of the adjustments each thing gets: the services in the order in which they are recorded, then each domain and its extras. */
    shares,
    products: eachProduct,
    domains: eachDomain,
    promotion: yield* unused,
    bundles,
    held,
    renewed,
    lines,
  };
});

/** Prices the add-ons that a service gets together with a change, for the service as that makes it. */
export const addedTo = Effect.fn("CartPricing.addedTo")(function* (
  parent: Pricing.Parent,
  addons: ReadonlyArray<CartAddon>,
  buyer: Pricing.Buyer,
) {
  const found = yield* Pricing.findProducts(Array.map(addons, Struct.get("productId")), buyer.currency);
  const offered = Pricing.sellableIn(found, (id) => ({ wanted: countIn(addons, id), kept: 0 }));
  const deciders = yield* Pricing.decidersFor(buyer);
  return yield* Effect.forEach(addons, ({ productId, quantity }, index) =>
    pipe(
      offered(productId),
      Effect.flatMap((product) =>
        Pricing.pricedAddon(
          product,
          { quantity, choices: [] },
          parent,
          buyer,
          byNothing.ofProduct(index),
          deciders,
          countIn(addons, productId),
        ),
      ),
      inPart(`addons.${index}`),
    ),
  );
});

/** Prices a cart by what the plugins in use decide, and says what it comes to with its taxes. */
export const quoted = Effect.fn("CartPricing.quoted")(function* <A extends Renewed>(
  given: WantedCart,
  buyer: Pricing.Buyer,
  renewing: Renewing<A>,
) {
  const { lines, ...priced } = yield* pricedBy(yield* Pricing.decidersFor(buyer), given, buyer, renewing);
  const totals = yield* Assessing.totals(buyer, lines);
  return {
    ...priced,
    totals,
    taxes: Tax.charges(totals, buyer.wording.translate),
    taxInclusive: buyer.taxes.inclusive,
  };
});

/** Prices a cart that is ordered as a whole or not at all. */
export const cart = Effect.fn("CartPricing.cart")(function* <A extends Renewed>(
  given: WantedCart,
  buyer: Pricing.Buyer,
  renewing: Renewing<A>,
) {
  const { bundles, domains, products, promotion, ...sums } = yield* quoted(given, buyer, renewing);
  yield* Effect.forEach(bundles, ({ parts }) => Effect.fromResult(parts), { discard: true });
  return {
    ...sums,
    products: yield* Effect.forEach(products, Effect.fromResult),
    domains: yield* Effect.forEach(domains, Effect.fromResult),
    promotion: yield* Effect.fromResult(promotion),
  };
});
export type PricedCart = Effect.Success<ReturnType<typeof cart>>;
