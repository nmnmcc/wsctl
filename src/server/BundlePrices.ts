/**
 * What bundles take off the parts of a cart. Each part that names a bundle has to be as the bundle wants it, and all of them
 * have to be there: then their price is divided over them, so that every line, tax and renewal goes by its own part.
 */
import { eq, inArray, type SQL, sql } from "drizzle-orm";
import { Array, Effect, Option, pipe, Predicate, Record, Result, Schema, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { Price } from "#domain/Amount";
import { type BundleContent, isDomainOf, isProductOf } from "#domain/Bundles";
import * as CalendarDate from "#domain/CalendarDate";
import type { BundledPart } from "#domain/Cart";
import * as Discount from "#domain/Discount";
import type { Refused } from "#domain/Errors";
import { BundleId, ProductId, TaxClassId } from "#domain/Ids";
import { type CurrencyCode, Slug } from "#domain/Text";
import { DomainExtra } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { standing } from "./OrderIncome.ts";
import * as Pricing from "./Pricing.ts";

const { bundles, orderBundles, orders } = tables;

/** How often a bundle is in the orders that stand. */
export const usesOf = Effect.map(
  Database,
  ({ read }) =>
    sql<number>`coalesce((${read
      .select({ sum: sql`sum(${orderBundles.times})::int` })
      .from(orderBundles)
      .innerJoin(orders, eq(orders.id, orderBundles.orderId))
      .where(sql`${standing} and ${orderBundles.bundleId} = ${bundles.id}`)}), 0)`,
);

/** The bundles that are meant, each with how often it was sold. */
export const find = Effect.fn("BundlePrices.find")(function* (which: SQL | undefined) {
  const { read } = yield* Database;
  return yield* read
    .select({
      ...Struct.pick(bundles, [
        "description",
        "endsOn",
        "groupId",
        "id",
        "isStopped",
        "maxUses",
        "name",
        "parts",
        "recurring",
        "slug",
        "startsOn",
        "sums",
      ]),
      uses: yield* usesOf,
    })
    .from(bundles)
    .where(which);
});
export type Bundle = Effect.Success<ReturnType<typeof find>>[number];

/** Makes orders with a bundle follow each other, so that it is not sold more often than it may be. */
export const lock = Effect.fn("BundlePrices.lock")(function* (cart: Parameters<typeof setsIn>[0]) {
  const ids = Array.dedupe(Array.map(setsIn(cart), Struct.get("bundleId")));
  if (Array.isReadonlyArrayEmpty(ids)) return;
  const writer = yield* Writer;
  yield* writer
    .select({ id: bundles.id })
    .from(bundles)
    .where(inArray(bundles.id, ids))
    .orderBy(bundles.id)
    .for("update");
});

/** Where a part of a set is in a cart. */
interface Place {
  readonly part: number;
  readonly kind: "domains" | "products";
  readonly index: number;
}

/** What is ordered together as one bundle. */
interface BundleSet {
  readonly bundleId: BundleId;
  readonly set: string;
  readonly places: ReadonlyArray<Place>;
}

interface Marked {
  readonly bundled?: BundledPart;
}

/** What tells what is ordered together as a bundle from everything else in a cart. */
export const keyOf = ({ bundleId, set }: Pick<BundledPart, "bundleId" | "set">): string => `${bundleId} ${set}`;

/** The bundles that the parts of a cart name, in the order in which they come. */
export const setsIn = ({
  domains,
  products,
}: {
  readonly products: ReadonlyArray<Marked>;
  readonly domains: ReadonlyArray<Marked>;
}): ReadonlyArray<BundleSet> => {
  const placed = (kind: Place["kind"], entries: ReadonlyArray<Marked>) =>
    Array.flatMap(entries, ({ bundled }, index) =>
      bundled === undefined ? [] : [{ ...bundled, place: { kind, index, part: bundled.part } }],
    );
  return pipe(
    [...placed("products", products), ...placed("domains", domains)],
    Array.groupBy((one) => keyOf(one)),
    Record.values,
    Array.map((together) => ({
      ...Struct.pick(together[0], ["bundleId", "set"]),
      places: Array.map(together, ({ place }) => place),
    })),
  );
};

/** Whether a bundle says what it costs in a currency. */
export const isPriced = (
  { parts, sums }: Pick<Bundle, "parts" | "sums">,
  { currency }: Pick<Pricing.Buyer, "currency">,
): boolean =>
  (Predicate.isNull(sums) || Record.has(sums, currency)) &&
  Array.every(parts, ({ discount }) => Predicate.isNull(discount) || Discount.isIn(discount, currency));

/** Whether a bundle can be ordered so many times more on a day, by whoever pays in a currency. */
export const isOffered = (
  { endsOn, isStopped, maxUses, startsOn, uses, ...bundle }: Bundle,
  buyer: Pick<Pricing.Buyer, "currency">,
  on: CalendarDate.CalendarDate,
  times = 1,
): boolean =>
  !isStopped &&
  (Predicate.isNull(startsOn) || !CalendarDate.isBefore(on, startsOn)) &&
  (Predicate.isNull(endsOn) || !CalendarDate.isAfter(on, endsOn)) &&
  (Predicate.isNull(maxUses) || uses + times <= maxUses) &&
  isPriced(bundle, buyer);

const Fees = Schema.Struct({ price: Price, setup: Price });

/** Something that has a price of its own in a bundle: a product, an add-on, a domain or what that has beside its name. */
const component = {
  /** What it is of the entry of the cart in that place. */
  of: Schema.TaggedUnion({
    Product: { index: Schema.Int, productId: ProductId },
    /** Without an extra it is the domain itself. */
    Domain: { index: Schema.Int, extra: Schema.NullOr(DomainExtra) },
  }),
  taxable: Schema.Boolean,
  taxClassId: Schema.NullOr(TaxClassId),
  /** What it costs by itself, as far as it is part of the bundle. */
  fees: Fees,
  /** What each renewal costs by itself. Nothing is taken off one that costs nothing anyway. */
  renewal: Price,
};
const Component = Schema.Struct(component);
type Component = typeof Component.Type;

/** The same with what a bundle takes off it. */
const Lowered = Schema.Struct({ ...component, off: Fees, offRenewal: Price });
type Lowered = typeof Lowered.Type;

/** A bundle in a cart whose price is kept for later, whatever becomes of the bundle until then. */
export const HeldBundle = Schema.Struct({
  bundleId: BundleId,
  set: Schema.String,
  slug: Schema.NullOr(Slug),
  name: Schema.String,
  /** Whether renewals cost less as well. */
  recurring: Schema.Boolean,
  parts: Schema.Array(Lowered),
});
export type HeldBundle = typeof HeldBundle.Type;

/** What a discount takes off some components that cost something together. */
const lessenedBy = (
  discount: Discount.Discount | null,
  components: ReadonlyArray<Component>,
  currency: CurrencyCode,
): ReadonlyArray<Lowered> => {
  if (discount === null) {
    return Array.map(components, (one) => ({ ...one, off: Pricing.free, offRenewal: Amount.zero }));
  }
  const prices = Array.map(components, ({ fees }) => fees.price);
  const setups = Array.map(components, ({ fees }) => fees.setup);
  const renewals = Array.map(components, Struct.get("renewal"));
  const off = Discount.off(discount, { price: Amount.sumAll(prices), setup: Amount.sumAll(setups) }, currency);
  const later = Discount.off(discount, { price: Amount.sumAll(renewals), setup: Amount.zero }, currency);
  const each = {
    prices: Amount.allocate(off.price, prices),
    setups: Amount.allocate(off.setup, setups),
    renewals: Amount.allocate(later.price, renewals),
  };
  return Array.map(components, (one, index) => ({
    ...one,
    off: { price: each.prices[index] ?? Amount.zero, setup: each.setups[index] ?? Amount.zero },
    offRenewal: each.renewals[index] ?? Amount.zero,
  }));
};

/** Divides a sum over all components in proportion to what they cost by themselves. A renewal costs what its first term does. */
const divided = (sum: Amount.Amount, components: ReadonlyArray<Component>): ReadonlyArray<Lowered> => {
  const costs = Array.flatMap(components, ({ fees: { price, setup } }) => [price, setup]);
  const off = Amount.allocate(Amount.max(Amount.zero, Amount.subtract(Amount.sumAll(costs), sum)), costs);
  return Array.map(components, (one, index) => {
    const price = off[2 * index] ?? Amount.zero;
    const setup = off[2 * index + 1] ?? Amount.zero;
    const first = Amount.subtract(one.fees.price, price);
    return {
      ...one,
      off: { price, setup },
      offRenewal: price === 0 ? Amount.zero : Amount.max(Amount.zero, Amount.subtract(one.renewal, first)),
    };
  });
};

/** What the price of a bundle depends on beside its parts. */
interface Circumstances {
  readonly on: CalendarDate.CalendarDate;
  /** The bundles that count in any case, if they are known already. */
  readonly known: ReadonlyArray<Bundle> | undefined;
  readonly deciders: Pricing.Deciders;
  /** How many of a product are ordered at once, which a decider may go by. */
  readonly togetherOf: (id: ProductId) => number;
}

/** What is in a cart, with what each costs without any bundle. */
interface AtList {
  readonly products: ReadonlyArray<
    readonly [wanted: Pricing.WantedProduct, Result.Result<Pricing.PricedItem, Refused>]
  >;
  readonly domains: ReadonlyArray<Result.Result<Pricing.PricedDomain, Refused>>;
}

const lesser = (self: Discount.Fees, that: Discount.Fees): Discount.Fees => ({
  price: Amount.min(self.price, that.price),
  setup: Amount.min(self.setup, that.setup),
});

/** What a product of a bundle costs by itself, with the add-ons that come with it. What the customer adds to it counts for itself. */
const ofProduct = Effect.fnUntraced(function* (
  content: Extract<BundleContent, { readonly _tag: "Product" }>,
  item: Pricing.PricedItem,
  index: number,
  buyer: Pricing.Buyer,
  { deciders, togetherOf }: Pick<Circumstances, "deciders" | "togetherOf">,
) {
  const { cycle, product, quantity } = item;
  const listed = yield* Pricing.list(product, buyer, { choices: content.choices, cycle, quantity });
  const bare = yield* Pricing.decide(listed, product, deciders, buyer, {
    addonOf: null,
    service: null,
    together: togetherOf(product.id),
  });
  const costing = ({ product: one }: Pricing.PricedService, fees: Discount.Fees): Component => ({
    of: { _tag: "Product", index, productId: one.id },
    ...Struct.pick(one, ["taxable", "taxClassId"]),
    fees,
    renewal: fees.price,
  });
  return [
    costing(item, lesser(bare.fees, item.fees)),
    ...Array.flatMap(content.addons, ({ productId }) =>
      pipe(
        Array.findFirst(item.addons, (addon) => addon.product.id === productId),
        Option.match({ onNone: () => [], onSome: (addon) => [costing(addon, addon.fees)] }),
      ),
    ),
  ];
});

/** The same for a domain. One that costs nothing beside a product is renewed as is agreed for that. */
const ofDomain = (
  content: Extract<BundleContent, { readonly _tag: "Domain" }>,
  { extras, fees, inclusion, item, line: { taxable, taxClassId } }: Pricing.PricedDomain,
  index: number,
): ReadonlyArray<Component> => [
  {
    of: { _tag: "Domain", index, extra: null },
    taxable,
    taxClassId,
    fees: { price: fees.first, setup: Amount.zero },
    renewal: inclusion === null ? Amount.Amount.make(fees.renewal) : Amount.zero,
  },
  ...Array.flatMap(extras, ({ extra, price }) => {
    const all = Amount.times(price, item.years);
    return Array.contains(content.extras, extra)
      ? [
          {
            of: { _tag: "Domain" as const, index, extra },
            taxable,
            taxClassId,
            fees: { price: all, setup: Amount.zero },
            renewal: all,
          },
        ]
      : [];
  }),
];

/**
 * Whether a product and each add-on that a part names is one service. What a bundle takes off something is taken off each
 * service of it, and would be more than the operator has said if there were several.
 */
const isSingle = (
  { addons: named }: Extract<BundleContent, { readonly _tag: "Product" }>,
  { addons, services }: Pricing.PricedItem,
): boolean =>
  services === 1 &&
  Array.every(named, ({ productId }) => Array.countBy(addons, ({ product }) => product.id === productId) === 1);

/** A product of a cart as it was chosen, with what counts where nothing was. An add-on for a service that is there is no part of anything. */
const productAt = (products: AtList["products"], index: number) =>
  Option.flatMap(Array.get(products, index), ([wanted, priced]) =>
    Option.map(
      Option.filter(Result.getSuccess(priced), ({ parentId }) => parentId === null),
      (item) => ({ item, chosen: { ...wanted, ...Struct.pick(item, ["choices", "cycle"]) } }),
    ),
  );

/** What a bundle takes off each part of a set, if every part is there as the bundle wants it. */
const partsOf = Effect.fnUntraced(function* (
  { parts, sums }: Bundle,
  { places }: BundleSet,
  { domains, products }: AtList,
  buyer: Pricing.Buyer,
  circumstances: Circumstances,
) {
  if (places.length !== parts.length) return yield* refuse("bundle_incomplete");
  const each = yield* Effect.forEach(parts, ({ content, discount }, index) =>
    Effect.gen(function* () {
      const place = Array.findFirst(places, ({ part }) => part === index);
      if (Option.isNone(place)) return yield* refuse("bundle_incomplete");
      const { index: at, kind } = place.value;
      if (content._tag === "Product" && kind === "products") {
        const item = productAt(products, at);
        if (Option.isSome(item) && isProductOf(content, item.value.chosen) && isSingle(content, item.value.item)) {
          return { discount, components: yield* ofProduct(content, item.value.item, at, buyer, circumstances) };
        }
      }
      if (content._tag === "Domain" && kind === "domains") {
        const domain = Option.flatMap(Array.get(domains, at), Result.getSuccess);
        if (Option.isSome(domain) && !domain.value.isPremium && isDomainOf(content, domain.value.item)) {
          return { discount, components: ofDomain(content, domain.value, at) };
        }
      }
      return yield* refuse("bundle_incomplete");
    }),
  );
  const sum = Predicate.isNull(sums) ? Option.none() : Record.get(sums, buyer.currency);
  return Option.match(sum, {
    onNone: () => Array.flatMap(each, ({ components, discount }) => lessenedBy(discount, components, buyer.currency)),
    onSome: (whole) => divided(whole, Array.flatMap(each, Struct.get("components"))),
  });
});

/** What becomes of the bundles in a cart: what each takes off its parts, or why it takes nothing off. */
export const priced = Effect.fn("BundlePrices.priced")(function* (
  sets: ReadonlyArray<BundleSet>,
  cart: AtList,
  buyer: Pricing.Buyer,
  circumstances: Circumstances,
) {
  const { known, on } = circumstances;
  const found = known ?? (yield* find(inArray(bundles.id, Array.dedupe(Array.map(sets, Struct.get("bundleId"))))));
  return yield* Effect.forEach(sets, (one, index) =>
    Effect.gen(function* () {
      const bundle = Option.getOrNull(Array.findFirst(found, ({ id }) => id === one.bundleId));
      const times = Array.countBy(sets, ({ bundleId }) => bundleId === one.bundleId);
      const parts =
        bundle === null || !(known !== undefined || isOffered(bundle, buyer, on, times))
          ? refuse("bundle_not_offered")
          : partsOf(bundle, one, cart, buyer, circumstances);
      return {
        ...Struct.pick(one, ["bundleId", "set"]),
        slug: bundle?.slug ?? null,
        name: bundle === null ? "" : buyer.wording.translate(bundle.name),
        recurring: bundle?.recurring ?? false,
        parts: yield* parts.pipe(Pricing.judged(`bundles.${index}`)),
      };
    }),
  );
});
export type PricedBundle = Effect.Success<ReturnType<typeof priced>>[number];

/** The bundles of a cart that take something off its parts. */
export const standingIn = (sets: ReadonlyArray<PricedBundle>): ReadonlyArray<HeldBundle> =>
  Array.flatMap(sets, ({ parts, ...bundle }) =>
    Result.match(parts, { onFailure: () => [], onSuccess: (lowered) => [{ ...bundle, parts: lowered }] }),
  );

/** What bundles take off the parts of a cart, by the place of each. Anything else costs less as `otherwise` says. */
export const reducing = (
  sets: ReadonlyArray<HeldBundle>,
  { wording: { messages } }: Pricing.Buyer,
  otherwise: { readonly ofProduct: Pricing.Reducing; readonly ofDomain: Pricing.ReducingDomain },
) => {
  const lowered = Array.flatMap(sets, ({ parts, recurring, ...bundle }) =>
    Array.map(parts, (part) => ({
      ...part,
      offRenewal: recurring ? part.offRenewal : Amount.zero,
      bundle: keyOf(bundle),
      described: (what: string) => messages.invoice.bundle(bundle.name, what),
    })),
  );
  return {
    ofProduct:
      (index: number): Pricing.Reducing =>
      (product, listed) =>
        pipe(
          Array.findFirst(
            lowered,
            ({ of }) => of._tag === "Product" && of.index === index && of.productId === product.id,
          ),
          Option.match({
            onNone: () => otherwise.ofProduct(product, listed),
            onSome: ({ bundle, described, off, offRenewal }) => ({
              off,
              renewals: offRenewal > 0 ? null : 0,
              promotionId: null,
              bundle,
              described,
            }),
          }),
        ),
    ofDomain:
      (index: number): Pricing.ReducingDomain =>
      (domain) => {
        const parts = Array.filterMap(lowered, ({ of, ...part }) =>
          of._tag === "Domain" && of.index === index ? Result.succeed({ ...part, extra: of.extra }) : Result.failVoid,
        );
        return pipe(
          Array.findFirst(parts, ({ extra }) => extra === null),
          Option.match({
            onNone: () => otherwise.ofDomain(domain),
            onSome: ({ bundle, described, off, offRenewal }) => ({
              off: off.price,
              offRenewal,
              bundle,
              described,
              extras: Array.flatMap(parts, ({ extra, ...one }) =>
                extra === null
                  ? []
                  : // An extra has its price for each year.
                    [{ extra, off: one.off.price, offRenewal: Amount.scale(one.offRenewal, 1, domain.years) }],
              ),
            }),
          }),
        );
      },
  };
};
