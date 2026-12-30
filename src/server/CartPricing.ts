/** What everything that is new in a cart costs, with what a promotion and bundles take off it. */
import { Array, Effect, Number, Predicate, Result, Struct } from "effect";

import type * as CalendarDate from "#domain/CalendarDate";
import type { ProductId } from "#domain/Ids";
import type { PromotionCode } from "#domain/Promotions";
import * as Tax from "#domain/Tax";
import { extensionOf } from "#domain/Text";

import * as BundlePrices from "./BundlePrices.ts";
import { refuse } from "./Ledger.ts";
import { Office } from "./Operation.ts";
import * as Pricing from "./Pricing.ts";
import * as Stock from "./Stock.ts";
import * as TemporaryAddresses from "./TemporaryAddresses.ts";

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
}

/** How many of a product there are among some. */
const countIn = (items: ReadonlyArray<Stock.Counted>, id: ProductId) =>
  Number.sumAll(
    Array.map(
      Array.filter(items, ({ productId }) => productId === id),
      Struct.get("quantity"),
    ),
  );

/** What lowers the price of an entry of a cart, by its place in that. */
interface Reducing {
  readonly ofProduct: (index: number) => Pricing.Reducing;
  readonly ofDomain: (index: number) => Pricing.ReducingDomain;
}

const byNothing: Reducing = { ofProduct: () => () => undefined, ofDomain: () => () => undefined };

/**
 * Prices what is new in a cart, as far as it can be ordered, and sums it up with the lines for what is renewed. Whatever
 * cannot be ordered says why.
 */
export const quoted = Effect.fn("CartPricing.quoted")(function* (
  given: WantedCart,
  buyer: Pricing.Buyer,
  renewed: ReadonlyArray<Tax.Line>,
) {
  const { today } = yield* Office;
  const on = given.since ?? today;
  const usable = Predicate.isString(given.promotion)
    ? yield* Pricing.usablePromotion(given.promotion, buyer, on).pipe(Pricing.judged("promotion"))
    : Result.succeed(given.promotion ?? undefined);
  const promotion = Result.getOrUndefined(usable);
  const all = Array.flatMap(given.products, (item) => [item, ...item.addons]);
  const found = yield* Pricing.findProducts(Array.map(all, Struct.get("productId")), buyer.currency);
  const kept = yield* Stock.keptBy(Array.flatMap(given.products, ({ waitId }) => Array.fromNullishOr(waitId)));
  const countsOf = (id: ProductId) => ({ wanted: countIn(all, id), kept: countIn(kept, id) });
  const isNamable = yield* TemporaryAddresses.among(
    Array.flatMap(given.products, ({ domain }) => Array.fromNullishOr(domain)),
  );
  const extensions = yield* Pricing.findExtensions(
    buyer,
    Array.getSomes(Array.map(given.domains, ({ name }) => extensionOf(name))),
  );
  const premiums = yield* Pricing.premiumsOf(given.domains, buyer);
  const pricedBy = Effect.fnUntraced(function* ({ ofDomain, ofProduct }: Reducing) {
    const products = yield* Effect.forEach(given.products, (item, index) =>
      Pricing.pricedItem(item, found, countsOf, isNamable, buyer, ofProduct(index)).pipe(
        Pricing.judged(`products.${index}`),
      ),
    );
    const domains = yield* Effect.forEach(given.domains, (item, index) =>
      Pricing.pricedDomain(extensions, premiums, item, buyer, ofDomain(index), Array.getSuccesses(products)).pipe(
        Pricing.judged(`domains.${index}`),
      ),
    );
    return { products, domains };
  });
  const sets = given.held === undefined ? BundlePrices.setsIn(given) : [];
  // A bundle divides its price by what each part costs otherwise.
  const bundles = Array.isReadonlyArrayEmpty(sets)
    ? []
    : yield* Effect.flatMap(pricedBy(byNothing), ({ domains, products }) =>
        BundlePrices.priced(sets, { domains, products: Array.zip(given.products, products) }, buyer, on, given.bundles),
      );
  const held = given.held ?? BundlePrices.standingIn(bundles);
  // Whoever has the price of a bundle gets nothing else off its parts.
  const { domains: eachDomain, products: eachProduct } = yield* pricedBy(
    BundlePrices.reducing(held, buyer, {
      ofProduct: Pricing.byPromotion(promotion, buyer),
      ofDomain: Pricing.domainByPromotion(promotion, buyer),
    }),
  );
  const products = Array.getSuccesses(eachProduct);
  const domains = Array.getSuccesses(eachDomain);
  const services = Array.flatMap(products, (item) => [item, ...item.addons]);
  const isUsed = Array.some(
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
    const others = promotion.domains === null ? "promotion_other_products" : "promotion_other_domains";
    return yield* refuse(isInBundle ? "promotion_in_bundle" : isNamed ? "promotion_other_cycle" : others).pipe(
      Pricing.judged("promotion"),
    );
  });
  const lines = [
    ...Array.flatMap(products, Pricing.linesOf),
    ...Array.flatMap(domains, ({ extras, line }) => [line, ...Array.map(extras, Struct.get("line"))]),
    ...renewed,
  ];
  const totals = Tax.compute(buyer.taxes, lines);
  return {
    products: eachProduct,
    domains: eachDomain,
    promotion: yield* unused,
    bundles,
    held,
    totals,
    taxes: Tax.charges(totals, buyer.wording.translate),
    taxInclusive: buyer.taxes.inclusive,
  };
});

/** Prices a cart that is ordered as a whole or not at all. */
export const cart = Effect.fn("CartPricing.cart")(function* (...wanted: Parameters<typeof quoted>) {
  const { bundles, domains, products, promotion, ...sums } = yield* quoted(...wanted);
  yield* Effect.forEach(bundles, ({ parts }) => Effect.fromResult(parts), { discard: true });
  return {
    ...sums,
    products: yield* Effect.forEach(products, Effect.fromResult),
    domains: yield* Effect.forEach(domains, Effect.fromResult),
    promotion: yield* Effect.fromResult(promotion),
  };
});
export type PricedCart = Effect.Success<ReturnType<typeof cart>>;
