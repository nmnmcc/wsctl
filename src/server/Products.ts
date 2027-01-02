/** The products on sale: what staff see and change of them. */
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, DateTime, Effect, Option, Order, Predicate, Record, Result, Schema, Struct } from "effect";

import type { ProductCommissionChoice } from "#domain/Affiliates";
import * as Amount from "#domain/Amount";
import type { CurrencyView } from "#domain/Currencies";
import type { Cycle, Recurring } from "#domain/Cycle";
import type { ProductGroupId, ProductId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import { PanelPlan } from "#domain/Modules";
import { convert } from "#domain/Money";
import type { PaidCycle } from "#domain/Prices";
import {
  Delivery,
  inList,
  Payment,
  type Place,
  pricesOf,
  type ProductChange,
  type ProductEdit,
  type ProductEntry,
  type ProductFilter,
  type ProductInput,
  type ProductPart,
  type ProductPublication,
  type ProductStart,
  type ProductView,
  type Retirement,
  type Supply,
  Shelf,
} from "#domain/Products";
import type { CurrencyCode } from "#domain/Text";
import { resolve } from "#domain/Translated";
import { LiveServiceStatus, type Metric, type SoldProductStatus } from "#domain/Vocabulary";

import { Actor, inPerson, system } from "./Actor.ts";
import * as Announcements from "./Announcements.ts";
import { freeSlug, logged, savePrices, shownPrice } from "./Catalog.ts";
import * as Colleagues from "./Colleagues.ts";
import * as Currencies from "./Currencies.ts";
import * as CustomFields from "./CustomFields.ts";
import { Database, Writer } from "./database/Database.ts";
import { last, placeIn } from "./database/Position.ts";
import {
  bundleProducts,
  bundles,
  optionGroupProducts,
  orders,
  productAddons,
  productRecommendations,
  products,
  productTraits,
  productTrials,
  productUpgrades,
  promotionNeeds,
  promotionProducts,
  promotions,
  services,
} from "./database/schema/index.ts";
import * as Jobs from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import * as Licenses from "./Licenses.ts";
import * as Modules from "./Modules.ts";
import { asked, audit, first, inPart, inquiry, known, Office, officeWording, operation } from "./Operation.ts";
import * as PanelPackages from "./PanelPackages.ts";
import * as PriceSpans from "./PriceSpans.ts";
import * as ProductDrafts from "./ProductDrafts.ts";
import * as ProductGroups from "./ProductGroups.ts";
import * as ProductVersions from "./ProductVersions.ts";
import * as SigningKeys from "./SigningKeys.ts";
import * as StockWaits from "./StockWaits.ts";
import { ownTemplate } from "./Templates.ts";
import * as Traits from "./Traits.ts";
import * as UsagePrices from "./UsagePrices.ts";

/** Where a product stands in the store, unless it is an add-on. */
const placeOf = ({ groupId, slug }: Pick<typeof products.$inferSelect, "groupId" | "slug">): Place | null =>
  Predicate.isNotNull(groupId) && Predicate.isNotNull(slug) ? { groupId, slug } : null;

/** All products and add-ons in their order, those that are not sold any more too. */
export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  const { code } = yield* Currencies.standard;
  const priced = yield* read.query.prices.findMany({
    where: { productId: { isNotNull: true } },
    orderBy: { currency: "asc", cycle: "asc" },
  });
  const costing = (id: ProductId, isMeant: (currency: CurrencyCode) => boolean) =>
    Array.map(
      Array.filter(priced, ({ currency, productId }) => productId === id && isMeant(currency)),
      shownPrice,
    );
  const packages = new Map(Array.map(yield* PanelPackages.setUp(null), (one) => [one.id, one] as const));
  const found = yield* read
    .select({
      id: products.id,
      groupId: products.groupId,
      name: products.name,
      slug: products.slug,
      kind: products.kind,
      module: products.module,
      feature: products.feature,
      needsNothing: products.needsNothing,
      isLicense: sql<boolean>`${products.license} is not null`,
      certificate: products.certificate,
      payType: products.payType,
      setup: products.setup,
      taxable: products.taxable,
      taxClassId: products.taxClassId,
      stock: products.stock,
      status: products.status,
      services: read.$count(
        services,
        and(eq(services.productId, products.id), inArray(services.status, LiveServiceStatus.literals)),
      ),
    })
    .from(products)
    .orderBy(asc(products.position), asc(products.id));
  const addons = yield* read.select().from(productAddons);
  return Array.map(found, ({ certificate, feature, groupId, slug, ...product }) => ({
    ...product,
    certificate: certificate?.offer.name ?? null,
    feature: feature?.key ?? null,
    packageName: packages.get(product.id)?.name || null,
    servers: packages.get(product.id)?.servers ?? [],
    parents: Array.flatMap(addons, ({ addonId, productId }) => (addonId === product.id ? [productId] : [])),
    place: placeOf({ groupId, slug }),
    prices: costing(product.id, (currency) => currency === code),
    otherPrices: costing(product.id, (currency) => currency !== code),
  })) satisfies ReadonlyArray<ProductEntry>;
}).pipe(Effect.withSpan("Products.list"));

/** So many of those made last that the list has when it is asked this. */
export const newest = Effect.fn("Products.newest")(function* (filter: ProductFilter, most: number) {
  const found = Array.sortWith(inList(yield* list, filter), Struct.get("id"), Order.flip(Order.String));
  return Array.map(Array.take(found, most), ({ id, name }) => ({ id, title: name }));
});

const Plan = Schema.toCodecJson(PanelPlan);

/** What a product tells its panel, which says what is wrong with it now, and not when the first account is made. */
const planColumns = ({ name, settings }: PanelPlan) =>
  Modules.checkedPlan(name, settings).pipe(
    inPart("delivery.plan"),
    Effect.map((moduleSettings) => ({ module: name, moduleSettings })),
  );

/** What each way to deliver a product sets. The others are cleared. */
const deliveryColumns = (delivery: Delivery) => {
  const none = {
    module: null,
    moduleSettings: {},
    serverGroup: "",
    feature: null,
    needsNothing: false,
    license: null,
    certificate: null,
  };
  return Delivery.match(delivery, {
    Staff: () => Effect.succeed(none),
    Nothing: () => Effect.succeed({ ...none, needsNothing: true }),
    Certificate: ({ offer, supplier }) =>
      Effect.succeed({ ...none, needsNothing: true, certificate: { supplier, offer } }),
    Account: ({ plan, serverGroup }) =>
      Effect.map(planColumns(plan), (columns) => ({ ...none, ...columns, serverGroup })),
    Feature: ({ feature }) => Effect.succeed({ ...none, feature }),
    License: ({ terms }) => Effect.succeed({ ...none, needsNothing: true, license: terms }),
  });
};

const deliveryOf = Effect.fnUntraced(function* ({
  certificate,
  feature,
  license,
  module: name,
  moduleSettings: settings,
  needsNothing,
  serverGroup,
}: typeof products.$inferSelect) {
  if (Predicate.isNotNull(feature)) return Delivery.make({ _tag: "Feature", feature });
  if (Predicate.isNotNull(license)) return Delivery.make({ _tag: "License", terms: license });
  if (Predicate.isNotNull(certificate)) return Delivery.make({ _tag: "Certificate", ...certificate });
  if (Predicate.isNull(name)) return Delivery.make({ _tag: needsNothing ? "Nothing" : "Staff" });
  const plan = yield* Effect.orDie(Schema.decodeEffect(Plan)({ name, settings }));
  return Delivery.make({ _tag: "Account", plan: yield* Modules.planInUse(plan), serverGroup });
});

/** When a product is paid, unless its payments say more about that. */
const usualTerms = { billingDay: null, chargeNextDays: 0, periods: null, renewAhead: null };

export const paymentColumns = Payment.match({
  Free: () => ({ payType: "free", ...usualTerms }) as const,
  Onetime: () => ({ payType: "onetime", ...usualTerms }) as const,
  Recurring: ({ billingDay, chargeNextDays, periods, renewAhead }) =>
    ({ payType: "recurring", billingDay, chargeNextDays, periods, renewAhead }) as const,
});

const columnsOf = Effect.fnUntraced(function* (input: ProductEdit) {
  const {
    addons: _addons,
    optionGroups: _options,
    parents: _parents,
    recommended: _recommended,
    upgrades: _upgrades,
    delivery,
    payment,
    place,
    ...columns
  } = input;
  const { farewellTemplateId, welcomeTemplateId } = columns;
  if (welcomeTemplateId !== null) yield* ownTemplate(welcomeTemplateId, "Service");
  if (farewellTemplateId !== null) yield* ownTemplate(farewellTemplateId, "Service");
  return {
    ...columns,
    ways: [...columns.ways],
    ...(place === null ? { groupId: null, slug: null } : Struct.pick(place, ["groupId", "slug"])),
    ...paymentColumns(payment),
    ...(yield* deliveryColumns(delivery)),
  };
});

/** Connects a product with what can be had with it, with what it can be changed to, and with what goes well with it. */
const connect = Effect.fnUntraced(function* (productId: ProductId, input: ProductEdit) {
  const writer = yield* Writer;
  yield* writer
    .delete(productAddons)
    .where(or(eq(productAddons.productId, productId), eq(productAddons.addonId, productId)));
  yield* writer.delete(optionGroupProducts).where(eq(optionGroupProducts.productId, productId));
  const upgrades = Array.filter(input.upgrades, ({ id }) => id !== productId);
  if (upgrades.length > 0) {
    yield* writer
      .insert(productUpgrades)
      .values(Array.map(upgrades, ({ by, id: upgradeId }) => ({ productId, upgradeId, by })));
  }
  const addons = [
    ...Array.map(input.addons, ({ atOrder, id: addonId }) => ({ productId, addonId, atOrder })),
    ...Array.map(input.parents, ({ atOrder, id: parentId }) => ({ productId: parentId, addonId: productId, atOrder })),
  ];
  if (addons.length > 0) yield* writer.insert(productAddons).values(addons);
  if (input.optionGroups.length > 0) {
    yield* writer
      .insert(optionGroupProducts)
      .values(Array.map(input.optionGroups, (groupId) => ({ productId, groupId })));
  }
  yield* writer.delete(productRecommendations).where(eq(productRecommendations.productId, productId));
  const recommended = input.place === null ? [] : Array.filter(input.recommended, ({ id }) => id !== productId);
  if (recommended.length > 0) {
    yield* writer.insert(productRecommendations).values(
      Array.map(recommended, ({ id: recommendedId, reason }, position) => ({
        productId,
        recommendedId,
        position,
        reason,
      })),
    );
  }
});

/**
 * Takes a product out of what its section compares it by, if it moves on. What can be changed to it stays only as long as
 * both are set up in the same way.
 */
const leave = Effect.fnUntraced(function* (productId: ProductId, { delivery, place }: ProductEdit) {
  const writer = yield* Writer;
  const { feature, license, module } = yield* deliveryColumns(delivery);
  const others = alias(products, "others");
  const isOtherwise = or(
    sql`${others.module} is distinct from ${module}`,
    Predicate.isNull(feature) ? isNotNull(others.feature) : isNull(others.feature),
    Predicate.isNull(license) ? isNotNull(others.license) : isNull(others.license),
  );
  yield* writer
    .delete(productUpgrades)
    .where(
      or(
        eq(productUpgrades.productId, productId),
        and(
          eq(productUpgrades.upgradeId, productId),
          inArray(productUpgrades.productId, writer.select({ id: others.id }).from(others).where(isOtherwise)),
        ),
      ),
    );
  yield* writer
    .delete(productTraits)
    .where(
      and(
        eq(productTraits.productId, productId),
        place === null ? undefined : ne(productTraits.groupId, place.groupId),
      ),
    );
});

const finish = Effect.fnUntraced(function* (productId: ProductId, input: ProductEdit) {
  yield* connect(productId, input);
  yield* savePrices([{ owner: { productId }, prices: pricesOf(input.payment) }]);
  if (input.place !== null) yield* Traits.learn(input.place.groupId);
  if (input.delivery._tag === "License") {
    yield* SigningKeys.prepareLicenses;
    // Services that were there before have no key yet.
    yield* Licenses.provide(eq(services.productId, productId));
  }
  yield* logged("RecordSaved", "product", input.name, productId);
});

/** A product with everything that staff edit of it. */
export const view = Effect.fn("Products.view")(function* (id: ProductId) {
  const { read } = yield* Database;
  const product = yield* asked(
    read.query.products.findFirst({
      where: { id },
      with: {
        prices: { orderBy: { currency: "asc", cycle: "asc" } },
        exchanges: true,
        ownAddons: true,
        ownParents: true,
        optionGroups: { columns: { id: true } },
        recommended: { orderBy: { position: "asc" } },
      },
    }),
  );
  const prices = Array.map(product.prices, shownPrice);
  const rules = Struct.pick(product, ["billingDay", "chargeNextDays", "periods", "renewAhead"]);
  const payments = {
    free: { _tag: "Free" },
    onetime: { _tag: "Onetime", prices },
    recurring: { _tag: "Recurring", prices, ...rules },
  } as const;
  return {
    ...Struct.pick(product, [
      "id",
      "name",
      "tagline",
      "label",
      "description",
      "pictureId",
      "searchTexts",
      "kind",
      "suspendsParent",
      "quantities",
      "setup",
      "reducedUntil",
      "ways",
      "requireDomain",
      "temporaryUnder",
      "nameservers",
      "stock",
      "arrivesOn",
      "taxable",
      "taxClassId",
      "withdrawable",
      "includedDomain",
      "status",
      "welcomeTemplateId",
      "termDays",
      "farewellTemplateId",
    ]),
    waits: yield* StockWaits.countsFor(id),
    retirement: Predicate.isNull(product.retiresOn)
      ? null
      : { on: product.retiresOn, replacementId: product.replacementId },
    place: placeOf(product),
    delivery: yield* deliveryOf(product),
    payment: yield* Effect.orDie(Schema.decodeUnknownEffect(Payment)(payments[product.payType])),
    upgrades: Array.map(product.exchanges, ({ by, upgradeId }) => ({ id: upgradeId, by })),
    addons: Array.map(product.ownAddons, ({ addonId, atOrder }) => ({ id: addonId, atOrder })),
    parents: Array.map(product.ownParents, ({ atOrder, productId }) => ({ id: productId, atOrder })),
    optionGroups: Array.map(product.optionGroups, Struct.get("id")),
    recommended: Array.map(product.recommended, ({ reason, recommendedId }) => ({ id: recommendedId, reason })),
  } satisfies ProductView;
});

/** Keeps a product as it is now, if that is another version, and forgets what waited to be so. */
const remember = Effect.fnUntraced(function* (id: ProductId, before: ProductView | null) {
  const now = yield* view(id);
  const parts = yield* ProductDrafts.written(now);
  yield* ProductDrafts.settle(id, parts);
  if (now.status !== "draft") yield* Announcements.release({ _tag: "Product", id });
  yield* PriceSpans.note(id);
  yield* ProductVersions.keep(
    id,
    before === null ? null : { status: before.status, parts: yield* ProductDrafts.written(before) },
    { status: now.status, parts },
  );
});

export const add = Effect.fn("Products.add")(function* (input: ProductInput) {
  const writer = yield* Writer;
  const { id } = yield* known(
    first(
      writer
        .insert(products)
        .values({ ...(yield* columnsOf(input)), position: last(products.position) })
        .returning({ id: products.id }),
    ),
  );
  yield* finish(id, input);
  yield* remember(id, null);
  if (input.kind === "server") yield* CustomFields.addServerFields(id);
  return id;
});

/** What there is to say of a product that is like most others. */
interface Plain extends Pick<ProductInput, "delivery" | "kind" | "name" | "requireDomain" | "status"> {
  readonly description?: ProductInput["description"];
  /** None if it is an add-on. */
  readonly groupId: ProductGroupId | null;
  /** The products that it goes with as an add-on. */
  readonly parents?: ReadonlyArray<ProductId>;
  readonly payment: Payment;
}

/** A price in one currency, and the fee for the setup if there is one. */
interface Plainly<C> {
  readonly cycle: C;
  readonly price: Amount.Amount;
  readonly setupFee?: Amount.Amount;
}

const worthIn =
  (own: CurrencyView, currency: CurrencyView) =>
  <C>({ cycle, price, setupFee = Amount.zero }: Plainly<C>) => ({
    currency: currency.code,
    cycle,
    price: convert(price, own, currency),
    setupFee: convert(setupFee, own, currency),
  });

/** What something costs that has prices in one currency. In each of the others it costs what that is worth. */
export const recurringIn = Effect.fnUntraced(function* (own: CurrencyView, prices: ReadonlyArray<Plainly<Recurring>>) {
  const all = Array.flatMap(yield* Currencies.list, (currency) => Array.map(prices, worthIn(own, currency)));
  return Payment.make({ _tag: "Recurring", prices: all, ...usualTerms });
});

/** The same of something with prices in the default currency, which may also be paid once. */
const startPayment = Effect.fnUntraced(function* (prices: ReadonlyArray<Plainly<PaidCycle>>) {
  const own = yield* Currencies.standard;
  const [once, recurring] = Array.partition(prices, ({ cycle, ...price }) =>
    cycle === "onetime" ? Result.succeed({ ...price, cycle }) : Result.fail({ ...price, cycle }),
  );
  if (Array.isReadonlyArrayEmpty(once)) return yield* recurringIn(own, recurring);
  const currencies = yield* Currencies.list;
  return Payment.make({
    _tag: "Onetime",
    prices: Array.flatMap(currencies, (currency) => Array.map(once, worthIn(own, currency))),
  });
});

/** The same of something with one price, which may also be free. */
export const plainPayment = (cycle: Cycle, price: Amount.Amount) =>
  cycle === "free" ? Effect.succeed(Payment.make({ _tag: "Free" })) : startPayment([{ cycle, price }]);

/** Adds a product that is like most others. Its address in the store follows its name. */
export const addPlain = Effect.fn("Products.addPlain")(function* ({
  description = {},
  groupId,
  parents = [],
  ...said
}: Plain) {
  const { settings } = yield* Office;
  return yield* add({
    ...said,
    place:
      groupId === null ? null : { groupId, slug: yield* freeSlug(products, resolve(said.name, [settings.language])) },
    tagline: {},
    label: {},
    description,
    pictureId: null,
    suspendsParent: false,
    reducedUntil: null,
    ways: [],
    quantities: "one",
    setup: "payment",
    temporaryUnder: null,
    nameservers: [],
    stock: null,
    taxable: true,
    taxClassId: null,
    withdrawable: "throughout",
    includedDomain: null,
    welcomeTemplateId: null,
    termDays: null,
    farewellTemplateId: null,
    upgrades: [],
    addons: [],
    parents: Array.map(parents, (parent) => ({ id: parent, atOrder: true })),
    optionGroups: [],
    recommended: [],
  });
});

/** The group where new products belong. One that is new as well can compare them by what their packages hold. */
export const shelfOf = (shelf: Shelf, measures: ReadonlyArray<Metric> = []) =>
  Shelf.match(shelf, {
    Group: ({ id }) => Effect.succeed(id),
    NewGroup: ({ name }) => ProductGroups.addNamed(name, { measures }),
  });

/** Begins with a product, in a group that may be new as well, or with an add-on. */
export const start = Effect.fn("Products.start")(function* ({
  delivery,
  description,
  kind,
  name,
  place,
  prices,
  status,
}: ProductStart) {
  return yield* addPlain({
    groupId: place._tag === "Addon" ? null : yield* shelfOf(place),
    parents: place._tag === "Addon" ? place.parents : [],
    name,
    description,
    kind,
    delivery,
    // An account or a machine is reached by a name of its own.
    requireDomain: kind !== "other" && place._tag !== "Addon",
    status,
    payment: yield* startPayment(prices),
  });
});

/** Nobody else changes the product until this is done. */
const locked = Effect.fnUntraced(function* (id: ProductId) {
  const writer = yield* Writer;
  yield* asked(first(writer.select({ id: products.id }).from(products).where(eq(products.id, id)).for("update")));
  return yield* view(id);
});

/** Changes a product, and customers see it at once unless it is a draft. */
export const edit = Effect.fn("Products.edit")(function* (id: ProductId, input: ProductEdit) {
  const writer = yield* Writer;
  const before = yield* locked(id);
  yield* leave(id, input);
  yield* writer
    .update(products)
    .set(yield* columnsOf(input))
    .where(eq(products.id, id));
  yield* finish(id, input);
  yield* remember(id, before);
});

/** Has changes of a product wait until somebody publishes them. Nobody but staff sees a draft, so that it is changed at once. */
export const draft = Effect.fn("Products.draft")(function* (id: ProductId, change: ProductChange) {
  const product = yield* locked(id);
  if (product.status === "draft") {
    yield* edit(id, { ...product, ...change });
    return;
  }
  if (change.delivery !== undefined) yield* deliveryColumns(change.delivery);
  yield* ProductDrafts.put(product, change);
});

/** Publishes some of what waits, now or at a time that is still to come. */
export const publish = Effect.fn("Products.publish")(function* (id: ProductId, { at, parts }: ProductPublication) {
  const { now } = yield* Office;
  const product = yield* locked(id);
  if (at !== null && DateTime.isGreaterThan(at, now)) {
    yield* ProductDrafts.schedule(id, parts, at);
  } else {
    const { parts: waiting } = yield* ProductDrafts.view(id);
    yield* edit(id, { ...product, ...Struct.pick(waiting, parts) });
  }
});

/** Has a part that was to be published at a time wait until somebody publishes it. */
export const postpone = Effect.fn("Products.postpone")(function* (id: ProductId, part: ProductPart) {
  yield* locked(id);
  yield* ProductDrafts.schedule(id, [part], null);
});

/** Orders that what is due is published. Whoever wanted that is the one who does it. */
export const orderPublications = operation(
  Effect.flatMap(ProductDrafts.takeDue, Effect.forEach(Jobs.publishProduct, { discard: true })),
).pipe(Effect.provideService(Actor, system), Effect.withSpan("Products.orderPublications"));

/** Publishes what was due. What somebody has changed since then goes on waiting, as nobody has said when it shall hold. */
export const publishDue = ({ adminId, dueAt, parts, productId }: Extract<Job, { _tag: "Publish" }>) =>
  operation(
    Effect.gen(function* () {
      yield* locked(productId);
      const { changes } = yield* ProductDrafts.view(productId);
      const due = Array.filter(
        changes,
        ({ changedAt, part }) => Array.contains(parts, part) && DateTime.isLessThanOrEqualTo(changedAt, dueAt),
      );
      if (Array.isReadonlyArrayEmpty(due)) return;
      if (adminId !== null) yield* Colleagues.requireStill(adminId, "catalog.change");
      yield* publish(productId, { parts: Array.map(due, Struct.get("part")), at: null }).pipe(
        // The product is there, so it is something that a part names.
        Effect.catchTag("NotFound", () => refuse("reference_missing")),
      );
    }),
  ).pipe(
    Effect.provideService(Actor, adminId === null ? system : inPerson(adminId)),
    Effect.withSpan("Products.publishDue"),
  );

/** The name of a product, by which staff know it. */
export const nameOf = Effect.fn("Products.nameOf")(function* (id: ProductId) {
  const { read } = yield* Database;
  const { translate } = yield* officeWording;
  const { name } = yield* asked(read.query.products.findFirst({ where: { id }, columns: { name: true } }));
  return translate(name);
});

type Listed = ReturnType<typeof pricesOf>[number];

/**
 * Puts other prices of a product into the store. What waits to be published gets them too, where it has the prices of
 * now, so that publishing it does not bring those back.
 */
export const reprice = Effect.fn("Products.reprice")(function* (
  id: ProductId,
  prices: ReadonlyArray<Pick<Listed, "currency" | "cycle" | "price">>,
) {
  const product = yield* locked(id);
  const { parts: waiting } = yield* ProductDrafts.view(id);
  const listed = pricesOf(product.payment);
  const repriced = (payment: Payment): Payment =>
    payment._tag === "Recurring"
      ? {
          ...payment,
          prices: Array.map(payment.prices, (own) => {
            const isOwn = ({ currency, cycle }: Pick<Listed, "currency" | "cycle">) =>
              currency === own.currency && cycle === own.cycle;
            const isListed = Array.some(listed, (one) => isOwn(one) && one.price === own.price);
            return Option.match(Array.findFirst(prices, isOwn), {
              onNone: () => own,
              onSome: ({ price }) => (isListed ? { ...own, price } : own),
            });
          }),
        }
      : payment;
  yield* edit(id, { ...product, payment: repriced(product.payment) });
  if (waiting.payment !== undefined) yield* ProductDrafts.follow(yield* view(id), repriced(waiting.payment));
});

const endless = { retiresOn: null, replacementId: null };

/** Changes whether a product is for sale, and until when. That publishes it, if it was a draft. */
const sell = Effect.fnUntraced(function* (
  id: ProductId,
  change: (
    before: ProductView,
  ) => Partial<Pick<typeof products.$inferInsert, "replacementId" | "retiresOn" | "status">>,
) {
  const writer = yield* Writer;
  const before = yield* locked(id);
  yield* writer.update(products).set(change(before)).where(eq(products.id, id));
  yield* remember(id, before);
  yield* logged("RecordSaved", "product", before.name, id);
});

/** Puts a product on sale, in the store or only for those who know its address. */
export const setStatus = Effect.fn("Products.setStatus")((id: ProductId, status: SoldProductStatus) =>
  // An end of its sale that is still to come stays as it is.
  sell(id, (before) => ({ status, ...(before.status === "retired" ? endless : {}) })),
);

/** What else there is of a product before its sale ends. */
export const outlook = Effect.fn("Products.outlook")(function* (id: ProductId) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const ofIt = read.select({ id: services.orderId }).from(services).where(eq(services.productId, id));
  const named = read
    .select({ id: promotionProducts.promotionId })
    .from(promotionProducts)
    .where(eq(promotionProducts.productId, id));
  const needing = read
    .select({ id: promotionNeeds.promotionId })
    .from(promotionNeeds)
    .where(eq(promotionNeeds.productId, id));
  return yield* Effect.all({
    pendingOrders: read.$count(orders, and(eq(orders.status, "pending"), inArray(orders.id, ofIt))),
    promotions: read.$count(
      promotions,
      and(
        or(inArray(promotions.id, named), inArray(promotions.id, needing)),
        or(isNull(promotions.endsOn), gte(promotions.endsOn, today)),
      ),
    ),
    bundles: read.$count(
      bundles,
      and(
        inArray(
          bundles.id,
          read.select({ id: bundleProducts.bundleId }).from(bundleProducts).where(eq(bundleProducts.productId, id)),
        ),
        eq(bundles.isStopped, false),
        or(isNull(bundles.endsOn), gte(bundles.endsOn, today)),
      ),
    ),
  });
});

/** Ends the sale of a product, at once or on a later day. */
export const retire = Effect.fn("Products.retire")(function* (id: ProductId, { on, replacementId }: Retirement) {
  const { today } = yield* Office;
  yield* sell(id, ({ retirement, status }) => {
    const isOver = status === "retired";
    return {
      // What is not sold any more has its day already.
      retiresOn: isOver ? (retirement?.on ?? today) : on,
      replacementId: replacementId === id ? null : replacementId,
      ...(on <= today ? { status: "retired" } : {}),
    };
  });
});

/** Leaves a product on sale that was to end. One that has ended stays as it is. */
export const keep = Effect.fn("Products.keep")((id: ProductId) =>
  sell(id, ({ status }) => ({ status, ...(status === "retired" ? {} : endless) })),
);

/** Ends the sale of the products whose day has come. */
export const retireDue = Effect.gen(function* () {
  const due = yield* inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const { today } = yield* Office;
      return yield* read
        .select({ id: products.id })
        .from(products)
        .where(and(lte(products.retiresOn, today), ne(products.status, "retired")));
    }),
  );
  yield* Effect.forEach(due, ({ id }) => operation(sell(id, () => ({ status: "retired" }))), { discard: true });
}).pipe(Effect.provideService(Actor, system), Effect.withSpan("Products.retireDue"));

/** Says how many are left, and when there will be more. */
export const setStock = Effect.fn("Products.setStock")(function* (id: ProductId, supply: Supply) {
  const writer = yield* Writer;
  const { name } = yield* asked(
    first(writer.update(products).set(supply).where(eq(products.id, id)).returning({ name: products.name })),
  );
  yield* logged("RecordSaved", "product", name, id);
});

/** What affiliates earn with a product, if it is not what they earn with the others. */
export const commission = Effect.fn("Products.commission")(function* (id: ProductId) {
  const { read } = yield* Database;
  return yield* asked(read.query.products.findFirst({ where: { id }, columns: { commission: true } }));
});

/** Sets what affiliates earn with a product from now on. */
export const setCommission = Effect.fn("Products.setCommission")(function* (
  id: ProductId,
  choice: ProductCommissionChoice,
) {
  const writer = yield* Writer;
  const { name } = yield* asked(
    first(writer.update(products).set(choice).where(eq(products.id, id)).returning({ name: products.name })),
  );
  yield* logged("RecordSaved", "product", name, id);
});

/** Makes a copy of a product, which nobody sees until staff have changed what shall differ. */
export const duplicate = Effect.fn("Products.duplicate")(function* (id: ProductId) {
  const writer = yield* Writer;
  const { id: _, place, ...original } = yield* view(id);
  const copy = yield* add({
    ...original,
    place: Predicate.isNull(place) ? null : { ...place, slug: yield* freeSlug(products, place.slug) },
    status: "draft",
  });
  yield* writer.insert(productTraits).select(
    writer
      .select({
        productId: sql`${copy}::uuid`.as("product_id"),
        traitId: productTraits.traitId,
        groupId: productTraits.groupId,
        value: productTraits.value,
      })
      .from(productTraits)
      .where(eq(productTraits.productId, id)),
  );
  const byUse = yield* UsagePrices.view(id);
  if (Array.some(Record.values(byUse), Predicate.isNotNull)) yield* UsagePrices.save(copy, byUse);
  const earned = yield* commission(id);
  if (Predicate.isNotNull(earned.commission)) yield* setCommission(copy, earned);
  return copy;
});

/** Deletes a product that nobody has ever ordered. */
export const remove = Effect.fn("Products.remove")(function* (id: ProductId) {
  const writer = yield* Writer;
  // The account of a trial that is still there keeps the product, as its server is still to be told to delete it.
  yield* writer.delete(productTrials).where(and(eq(productTrials.productId, id), isNotNull(productTrials.goneAt)));
  const { name } = yield* asked(
    first(writer.delete(products).where(eq(products.id, id)).returning({ name: products.name })),
  );
  yield* logged("RecordDeleted", "product", name);
});

export const arrange = Effect.fn("Products.arrange")(function* (ids: ReadonlyArray<ProductId>) {
  const writer = yield* Writer;
  yield* writer
    .update(products)
    .set({ position: placeIn(ids, products.id) })
    .where(inArray(products.id, [...ids]));
  yield* audit({ _tag: "RecordsArranged", record: "product" });
});
