/** Bundles as staff put them together. `BundlePrices.ts` says what one costs, and `BundleOffers.ts` how the store shows it. */
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { Array, Effect, Option, pipe, Struct } from "effect";

import type { BundleContent, BundleFilter, BundleInput, BundleStop, BundleUse, BundleView } from "#domain/Bundles";
import * as Cycle from "#domain/Cycle";
import type { BundleId, ProductId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import type { BundleChoosable } from "#domain/Selling";
import type { Translated } from "#domain/Translated";

import * as BundlePrices from "./BundlePrices.ts";
import * as Currencies from "./Currencies.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { matching, searchable } from "./database/Search.ts";
import { refuse } from "./Ledger.ts";
import { asked, audit, first, inPart, known, Office, officeWording } from "./Operation.ts";
import * as OrderIncome from "./OrderIncome.ts";
import * as Pricing from "./Pricing.ts";
import { standingOf } from "./Promotions.ts";
import * as Services from "./Services.ts";
import { shopperOf } from "./Shoppers.ts";
import * as Upgrades from "./Upgrades.ts";

const { bundleProducts, bundles, orderBundles, orders, productGroups, products } = tables;

/** The products and add-ons in a part. */
const productsIn = (content: BundleContent) =>
  content._tag === "Product" ? [content.productId, ...Array.map(content.addons, Struct.get("productId"))] : [];

/** What the products and add-ons in some parts are called. */
const namesIn = Effect.fnUntraced(function* (parts: BundleInput["parts"]) {
  const { read } = yield* Database;
  const named = yield* read
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(inArray(products.id, Array.dedupe(Array.flatMap(parts, ({ content }) => productsIn(content)))));
  return (id: ProductId) => Array.findFirst(named, (one) => one.id === id);
});

/** The bundles that match, the newest first. */
export const list = Effect.fn("Bundles.list")(function* (filter: BundleFilter) {
  const { read } = yield* Database;
  const found = yield* read
    .select({
      ...Struct.pick(bundles, ["endsOn", "id", "maxUses", "name", "parts", "slug", "startsOn", "sums"]),
      uses: yield* BundlePrices.usesOf,
      standing: yield* standingOf(bundles, yield* BundlePrices.usesOf),
      group: productGroups.name,
    })
    .from(bundles)
    .leftJoin(productGroups, eq(productGroups.id, bundles.groupId))
    .where(
      and(
        filter.before === undefined ? undefined : lt(bundles.id, filter.before),
        matching(filter.search, searchable.bundle(bundles)),
      ),
    )
    .orderBy(desc(bundles.id))
    .limit(oneMore(filter));
  const nameOf = yield* namesIn(Array.flatMap(found, ({ parts }) => parts));
  const nameIn = (content: BundleContent) =>
    content._tag === "Domain" ? null : Option.getOrNull(Option.map(nameOf(content.productId), Struct.get("name")));
  return pageOf(
    Array.map(found, ({ parts, ...bundle }) => ({
      ...bundle,
      parts: Array.map(parts, ({ content }) => nameIn(content)),
    })),
    filter,
  );
});

export const view = Effect.fn("Bundles.view")(function* (id: BundleId) {
  const { read } = yield* Database;
  const [found] = yield* read
    .select({
      ...Struct.pick(bundles, [
        "description",
        "endsOn",
        "groupId",
        "id",
        "maxUses",
        "name",
        "parts",
        "recurring",
        "slug",
        "startsOn",
        "sums",
      ]),
      uses: yield* BundlePrices.usesOf,
      standing: yield* standingOf(bundles, yield* BundlePrices.usesOf),
      group: productGroups.name,
    })
    .from(bundles)
    .leftJoin(productGroups, eq(productGroups.id, bundles.groupId))
    .where(eq(bundles.id, id));
  const bundle = yield* asked(Effect.succeed(found));
  const { parts } = bundle;
  const nameOf = yield* namesIn(parts);
  const chosen = yield* Services.chosenAmong(
    Array.flatMap(parts, ({ content }) => (content._tag === "Product" ? [content.choices] : [])),
  );
  return {
    ...bundle,
    contents: Array.map(parts, ({ content }) =>
      content._tag === "Domain"
        ? null
        : Option.getOrNull(
            Option.map(nameOf(content.productId), (product) => ({
              product,
              options: chosen(content.choices),
              addons: Array.flatMap(content.addons, ({ productId, quantity }) =>
                Array.map(Option.toArray(nameOf(productId)), (addon) => ({ product: addon, quantity })),
              ),
            })),
          ),
    ),
  } satisfies BundleView;
});

/** What came of a bundle: what orders with it have brought in, together with whatever else is in them. */
export const use = Effect.fn("Bundles.use")(function* (id: BundleId) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const days = yield* asked(read.query.bundles.findFirst({ where: { id }, columns: { endsOn: true, startsOn: true } }));
  const which = inArray(
    orders.id,
    read.select({ id: orderBundles.orderId }).from(orderBundles).where(eq(orderBundles.bundleId, id)),
  );
  return (yield* OrderIncome.during(which, days, today)) satisfies BundleUse;
});

/** What can be chosen for a product of a bundle, with what that adds to its price in the default currency. */
export const choosable = Effect.fn("Bundles.choosable")(function* (id: ProductId, wanted: Cycle.Cycle | undefined) {
  const { settings } = yield* Office;
  const { buyer, currency } = yield* shopperOf({
    customerId: null,
    language: settings.language,
    currency: (yield* Currencies.standard).code,
  });
  const product = yield* asked(Pricing.findProduct(id, currency.code));
  const cycle =
    wanted ??
    pipe(
      Cycle.Cycle.literals,
      Array.findFirst((one) => Option.isSome(Pricing.offerIn(product, one))),
      Option.getOrElse(() => "free" as const),
    );
  return {
    ...Upgrades.choosableIn(product, cycle, { ...buyer, seesHidden: true }, currency),
    quantities: product.quantities,
  } satisfies BundleChoosable;
});

/** Refuses so many of something that they are several services, as what a bundle takes off is taken off one. */
const oneThing = Effect.fnUntraced(function* (product: Pick<Pricing.Product, "quantities">, quantity: number) {
  const { services } = yield* Pricing.split(product, quantity);
  return services > 1 ? yield* refuse("quantity_not_offered") : undefined;
});

/** Refuses a part that nobody could order, whatever they choose of what it leaves open. */
const expectSold = Effect.fnUntraced(function* (
  { addons, choices, cycle, productId, quantity }: typeof BundleContent.cases.Product.Type,
  sold: ReadonlyArray<Pricing.Product>,
) {
  const wording = yield* officeWording;
  const product = yield* Option.match(
    Array.findFirst(sold, ({ id }) => id === productId),
    { onNone: () => refuse("reference_missing"), onSome: Effect.succeed },
  );
  const { payType } = product;
  if (cycle !== null && (payType === "recurring" ? !Cycle.isRecurring(cycle) : cycle !== payType)) {
    return yield* refuse("cycle_not_offered");
  }
  yield* oneThing(product, quantity);
  yield* Pricing.chosenFor(
    product,
    { seesHidden: true, wording },
    { choices, cycle: cycle ?? (payType === "recurring" ? "monthly" : payType) },
  );
  return yield* Effect.forEach(
    addons,
    Effect.fnUntraced(function* (chosen) {
      const addon = Array.findFirst(product.addons, ({ id }) => id === chosen.productId);
      if (Option.isNone(addon)) return yield* refuse("addon_not_offered");
      return yield* oneThing(addon.value, chosen.quantity);
    }),
    { discard: true },
  );
});

/** Refuses parts of which one could never be ordered. */
const expectAllSold = Effect.fnUntraced(function* (parts: BundleInput["parts"]) {
  const { code } = yield* Currencies.standard;
  const sold = yield* Pricing.findProducts(
    Array.flatMap(parts, ({ content }) => (content._tag === "Product" ? [content.productId] : [])),
    code,
  );
  yield* Effect.forEach(parts, ({ content }, index) =>
    content._tag === "Domain" ? Effect.void : expectSold(content, sold).pipe(inPart(`parts.${index}`)),
  );
});

/** Names the products and add-ons that a bundle keeps from being deleted. */
const refer = Effect.fnUntraced(function* (bundleId: BundleId, { parts }: BundleInput) {
  const writer = yield* Writer;
  yield* writer.delete(bundleProducts).where(eq(bundleProducts.bundleId, bundleId));
  const ids = Array.dedupe(Array.flatMap(parts, ({ content }) => productsIn(content)));
  if (ids.length > 0) {
    yield* writer.insert(bundleProducts).values(Array.map(ids, (productId) => ({ bundleId, productId })));
  }
});

const nameOf = (name: Translated) => Effect.map(officeWording, ({ translate }) => translate(name));

const saved = Effect.fnUntraced(function* (id: BundleId, name: Translated) {
  yield* audit({ _tag: "RecordSaved", record: "bundle", name: yield* nameOf(name), recordId: id });
});

export const add = Effect.fn("Bundles.add")(function* (input: BundleInput) {
  const writer = yield* Writer;
  yield* expectAllSold(input.parts);
  const { id } = yield* known(first(writer.insert(bundles).values(input).returning({ id: bundles.id })));
  yield* refer(id, input);
  yield* saved(id, input.name);
  return id;
});

export const edit = Effect.fn("Bundles.edit")(function* (id: BundleId, input: BundleInput) {
  const writer = yield* Writer;
  yield* expectAllSold(input.parts);
  yield* asked(first(writer.update(bundles).set(input).where(eq(bundles.id, id)).returning({ id: bundles.id })));
  yield* refer(id, input);
  yield* saved(id, input.name);
});

/** Ends a bundle before its last day, or lets it go on. What was ordered with it is renewed as was agreed. */
export const stop = Effect.fn("Bundles.stop")(function* (id: BundleId, { isStopped }: BundleStop) {
  const writer = yield* Writer;
  const { name } = yield* asked(
    first(writer.update(bundles).set({ isStopped }).where(eq(bundles.id, id)).returning({ name: bundles.name })),
  );
  yield* saved(id, name);
});

/** Deletes a bundle that was never ordered. */
export const remove = Effect.fn("Bundles.remove")(function* (id: BundleId) {
  const writer = yield* Writer;
  const { name } = yield* asked(
    first(writer.delete(bundles).where(eq(bundles.id, id)).returning({ name: bundles.name })),
  );
  yield* audit({ _tag: "RecordDeleted", record: "bundle", name: yield* nameOf(name) });
});
