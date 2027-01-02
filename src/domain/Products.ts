/** The products on sale, as staff edit them. */
import { Array, Predicate, Schema, String, Struct } from "effect";

import { isAsked, orAllBut } from "./AllBut.ts";
import { Price } from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { Nameservers } from "./Cart.ts";
import { Recurring } from "./Cycle.ts";
import { OptionGroupId, PictureId, ProductGroupId, ProductId, ServerId, TemplateId } from "./Ids.ts";
import { IncludedDomain } from "./IncludedDomains.ts";
import { LicenseTerms } from "./Licenses.ts";
import { GatewayName, ModuleName, PanelName, PanelPlan } from "./Modules.ts";
import { Money } from "./Money.ts";
import { OnetimePrices, PaidCycle, Prices, RecurringPrices } from "./Prices.ts";
import { expects } from "./Problem.ts";
import { DaysAhead } from "./Renewals.ts";
import { SearchTexts } from "./SearchTexts.ts";
import { CertificateOffer } from "./SiteCertificates.ts";
import { Taxable } from "./Tax.ts";
import { HostName, Line, OptionalLine, Slug } from "./Text.ts";
import { languagesOf, MaybeLine, TranslatedLine, TranslatedNotes } from "./Translated.ts";
import { usually } from "./Usual.ts";
import {
  ExchangeBy,
  PayType,
  ProductKind,
  ProductStatus,
  PublishedProductStatus,
  Quantities,
  Setup,
  Withdrawable,
} from "./Vocabulary.ts";

/** How a product is paid for, with the prices that fit. */
export const Payment = Schema.TaggedUnion({
  Free: {},
  Onetime: { prices: OnetimePrices },
  Recurring: {
    prices: RecurringPrices,
    /** The day of the month on which everyone is billed, if it is the same one. */
    billingDay: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 31 }))),
    /** If the first period has fewer days than this, the next one is charged with it. */
    chargeNextDays: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 31 })),
    /** After how many periods it is paid for in full; without a number never. */
    periods: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1200 }))),
    /** How early customers can renew it, if not as early as the settings say. */
    renewAhead: Schema.NullOr(DaysAhead),
  },
});
export type Payment = typeof Payment.Type;

export const pricesOf = Payment.match({
  Free: (): Prices => [],
  Onetime: ({ prices }): Prices => prices,
  Recurring: ({ prices }): Prices => prices,
});

export const Stock = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1_000_000_000 }));

/** Where a product stands in the store. */
export const Place = Schema.Struct({ groupId: ProductGroupId, slug: Slug });
export type Place = typeof Place.Type;

/** A setting of the account of a service, which an add-on for it changes. */
export const Feature = Schema.Struct({
  /** The name of the setting at the panel. */
  key: Line,
  /** What it is set to. If it is empty, that is how many there are of the add-on. */
  value: OptionalLine,
});
export type Feature = typeof Feature.Type;

const ways = {
  /** Staff set it up. A service waits until they say that it is, and only then its customer hears that it is ready. */
  Staff: {},
  /** There is nothing to set up, as with a support plan. A service runs as soon as its time has come. */
  Nothing: {},
  /** A certificate for names that its customer says, which is bought of a supplier, as that sells it. */
  Certificate: { supplier: ModuleName, offer: CertificateOffer },
  /** An account of its own at a panel, on a server of the group, or on any if the group is empty. */
  Account: { plan: PanelPlan, serverGroup: OptionalLine },
  /** A change of the account that the service has that it is for. Only an add-on is set up like this. */
  Feature: { feature: Feature },
  /** A key for software of the operator, whose program asks wsctl whether it may run. */
  License: { terms: LicenseTerms },
} as const;

/** What is set up of a product, and where. */
export const Delivery = Schema.TaggedUnion(ways);
export type Delivery = typeof Delivery.Type;

/** Products that each stand in a list once, with what is said of each there. */
const eachOnce = <S extends Schema.Top & { readonly Type: { readonly id: ProductId } }>(entry: S) =>
  Schema.Array(entry).check(
    Schema.makeFilter((all) => new Set(Array.map(all, Struct.get("id"))).size === all.length, expects("unique")),
  );

/** A product that a service can be changed to. */
export const Exchange = Schema.Struct({
  id: ProductId,
  /** Whether customers can do that by themselves, or only staff for them. */
  by: ExchangeBy,
});
export type Exchange = typeof Exchange.Type;

/** An add-on that can be had with a product, or a product with which an add-on can be had. */
export const Extra = Schema.Struct({
  id: ProductId,
  /** Whether the store shows it while the product is ordered. Services that are there can get it in any case. */
  atOrder: Schema.Boolean,
});
export type Extra = typeof Extra.Type;

/** A product that the store shows beside another one, as it goes well with it. */
export const Recommendation = Schema.Struct({
  id: ProductId,
  /** Why, in one sentence that customers read. It can be left blank. */
  reason: MaybeLine,
});
export type Recommendation = typeof Recommendation.Type;

const parts = {
  /** What has no place in the store is an add-on: it is sold with other products only. */
  place: Schema.NullOr(Place),
  name: TranslatedLine,
  /** What it is in one line, which stands below its name. */
  tagline: MaybeLine,
  /** A few words that set it apart from the others of its group, such as "Most popular". */
  label: MaybeLine,
  description: TranslatedNotes,
  /** What the store shows beside its name. */
  pictureId: Schema.NullOr(PictureId),
  kind: ProductKind,
  delivery: Delivery,
  /** Whether the service that it is for is suspended as well as long as the add-on is not paid. */
  suspendsParent: Schema.Boolean,
  payment: Payment,
  /**
   * Until when the store says by how much it is cheaper than before. What it cost before is the lowest price of the 30 days
   * until it became cheaper, which wsctl has written down. Nothing is said without a day, or where it is not cheaper.
   */
  reducedUntil: Schema.NullOr(CalendarDate),
  /**
   * The only ways in which customers can pay for it, when they order it and whenever it is renewed. Without any, it is every
   * way that is offered. One that staff have chosen for a service or an invoice pays it as well.
   */
  ways: Schema.Array(GatewayName).check(Schema.isUnique()),
  quantities: Quantities,
  setup: Setup,
  requireDomain: Schema.Boolean,
  /**
   * The name below which its customers can choose a temporary address, such as `tokyo1.example.net`. Every name below it has
   * to lead to the server. If it needs no domain, it is ordered with such an address only. A server never has one.
   */
  temporaryUnder: Schema.NullOr(HostName),
  /** The name servers that a domain needs that leads to it. Without any, they are those of the server on which it is set up. */
  nameservers: Nameservers,
  ...Taxable.fields,
  /** For how long private customers can withdraw from a contract about it, where the operator grants them that at all. */
  withdrawable: Withdrawable,
  /** The domain that comes with it at no extra cost, if one does. Add-ons bring none. */
  includedDomain: Schema.NullOr(IncludedDomain),
  /** What welcomes the customer to it, if not the usual message. */
  welcomeTemplateId: Schema.NullOr(TemplateId),
  /** After how many days it ends by itself; without a number never. */
  termDays: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3650 }))),
  /** What the customer reads when it has ended, if not the usual message. */
  farewellTemplateId: Schema.NullOr(TemplateId),
  /** The products that a service can be changed to. */
  upgrades: eachOnce(Exchange),
  /** The products that can be had with it, and those with which it can be had. */
  addons: eachOnce(Extra),
  parents: eachOnce(Extra),
  optionGroups: Schema.UniqueArray(OptionGroupId),
  /** What the store shows beside it, the best first. An add-on has nothing like that. */
  recommended: eachOnce(Recommendation).check(Schema.isMaxLength(20)),
};

const more = {
  /** What search engines show. It stays as it is if it is left out. */
  searchTexts: Schema.optionalKey(SearchTexts),
  /** How many are left; no limit without a number. Left out if it shall stay, for it changes with every order. */
  stock: Schema.optionalKey(Schema.NullOr(Stock)),
};

/** A product as it is to be. Whether it is for sale is said apart. */
export const ProductEdit = Schema.Struct({ ...parts, ...more });
export type ProductEdit = typeof ProductEdit.Type;

/**
 * A new product. What is left out is as with most of them: it is sold one at a time and set up once it is paid, its price is
 * taxed, and private customers can withdraw from it for the whole time. Nothing goes with it, and it does not end by itself.
 */
export const ProductInput = Schema.Struct({
  ...ProductEdit.fields,
  status: ProductStatus,
  tagline: parts.tagline.pipe(usually({})),
  label: parts.label.pipe(usually({})),
  description: parts.description.pipe(usually({})),
  pictureId: parts.pictureId.pipe(usually(null)),
  suspendsParent: parts.suspendsParent.pipe(usually(false)),
  reducedUntil: parts.reducedUntil.pipe(usually(null)),
  ways: parts.ways.pipe(usually([])),
  quantities: parts.quantities.pipe(usually("one")),
  setup: parts.setup.pipe(usually("payment")),
  temporaryUnder: parts.temporaryUnder.pipe(usually(null)),
  nameservers: parts.nameservers.pipe(usually([])),
  taxable: parts.taxable.pipe(usually(true)),
  taxClassId: parts.taxClassId.pipe(usually(null)),
  withdrawable: parts.withdrawable.pipe(usually("throughout")),
  includedDomain: parts.includedDomain.pipe(usually(null)),
  welcomeTemplateId: parts.welcomeTemplateId.pipe(usually(null)),
  termDays: parts.termDays.pipe(usually(null)),
  farewellTemplateId: parts.farewellTemplateId.pipe(usually(null)),
  upgrades: parts.upgrades.pipe(usually([])),
  addons: parts.addons.pipe(usually([])),
  parents: parts.parents.pipe(usually([])),
  optionGroups: parts.optionGroups.pipe(usually([])),
  recommended: parts.recommended.pipe(usually([])),
});
export type ProductInput = typeof ProductInput.Type;

/**
 * Everything about a product that somebody has to publish before customers see it. What is not among it holds at once: how
 * many are left, and whether it is for sale.
 */
const published = { ...parts, searchTexts: SearchTexts };
export const ProductParts = Schema.Struct(published);
export const ProductPart = Schema.Literals(Struct.keys(published));
export type ProductPart = typeof ProductPart.Type;

/** Some of it, as it is to be. */
export const ProductChange = Schema.Struct(Struct.map(published, Schema.optionalKey));
export type ProductChange = typeof ProductChange.Type;

/** What staff want to change of a product and have not published. All of them share it. */
export const ProductDraft = Schema.Struct({
  /** What would change, as it would be. */
  parts: ProductChange,
  /** Who wanted each part so, the latest first. */
  changes: Schema.Array(
    Schema.Struct({
      part: ProductPart,
      /** Without a name it was somebody who is no administrator any more. */
      admin: Schema.NullOr(Schema.String),
      changedAt: Schema.DateTimeUtc,
      /** When it is published by itself. With `null` somebody has to do it. */
      publishAt: Schema.NullOr(Schema.DateTimeUtc),
    }),
  ),
});
export type ProductDraft = typeof ProductDraft.Type;

/** What of the draft holds from a moment on. */
export const ProductPublication = Schema.Struct({
  parts: Schema.UniqueArray(ProductPart),
  /** When customers see it. With `null`, and with a moment that is over, they see it at once. */
  at: Schema.NullOr(Schema.DateTimeUtc),
});
export type ProductPublication = typeof ProductPublication.Type;

/** A product as it was from one day to the next. */
export const ProductVersion = Schema.Struct({
  number: Schema.Int,
  status: PublishedProductStatus,
  /** What is different from the version before. The first one has nothing here. */
  parts: Schema.Array(ProductPart),
  /** What it cost in the default currency for the shortest time that could be paid for, if it cost anything. */
  price: Schema.NullOr(Schema.Struct({ amount: Money, cycle: PaidCycle })),
  /** Who published it, unless that is no administrator any more or wsctl itself did. */
  admin: Schema.NullOr(Schema.String),
  publishedAt: Schema.DateTimeUtc,
});
export type ProductVersion = typeof ProductVersion.Type;

const StartedStatus = ProductStatus.pick(["draft", "listed"]);

const shelves = { Group: { id: ProductGroupId }, NewGroup: { name: TranslatedLine } } as const;

/** Where new products are sold: in a group of the store that is there, or in a new one at its end. */
export const Shelf = Schema.TaggedUnion(shelves);
export type Shelf = typeof Shelf.Type;

/** A price in the default currency, and the fee for the setup. */
const StartPrice = Schema.Struct({ cycle: PaidCycle, price: Price, setupFee: Price });
/** What is paid once has one price, and everything else one for each cycle in which it can be paid. */
const StartPrices = Schema.NonEmptyArray(StartPrice).check(
  Schema.makeFilter(
    (prices) =>
      prices.length === 1 ||
      (Array.every(prices, ({ cycle }) => cycle !== "onetime") &&
        new Set(Array.map(prices, Struct.get("cycle"))).size === prices.length),
    expects("unique"),
  ),
);

/** What it takes to begin with a product. All else is as with most of them, until staff change it. */
export const ProductStart = Schema.Struct({
  name: TranslatedLine,
  /** Where it is sold: in a group of the store that is there, in a new one at its end, or as an add-on with others. */
  place: Schema.TaggedUnion({ ...shelves, Addon: { parents: Schema.UniqueArray(ProductId) } }),
  kind: ProductKind,
  description: TranslatedNotes,
  /** What sets it up: a panel, staff, or nothing as it needs nothing. A change of another account is said later. */
  delivery: Schema.TaggedUnion(Struct.omit(ways, ["Feature"])),
  /** What it costs in the default currency. In every other one it costs as much by the exchange rate. */
  prices: StartPrices,
  /** Whether it is for sale at once, or a draft that nobody but staff sees. */
  status: StartedStatus,
});
export type ProductStart = typeof ProductStart.Type;

/** The end of the sale of a product. Who has it keeps it, and goes on renewing it. */
export const Retirement = Schema.Struct({
  /** The first day on which nobody can order it any more. */
  on: CalendarDate,
  /** The product that its address in the store leads to from then on, as long as that one is sold. */
  replacementId: Schema.NullOr(ProductId),
});
export type Retirement = typeof Retirement.Type;

/** What else there is of a product whose sale ends. All of it stays as it is. */
export const RetirementOutlook = Schema.Struct({
  /** Orders that staff have not accepted yet. */
  pendingOrders: Schema.Int,
  /** Promotions that are for this product by name and have not ended. */
  promotions: Schema.Int,
  /** Bundles with it that have not ended. Nobody can order them any more after that. */
  bundles: Schema.Int,
});
export type RetirementOutlook = typeof RetirementOutlook.Type;

/** How much there is of a product. */
export const Supply = Schema.Struct({
  /** How many are left. There is no limit without a number. */
  stock: Schema.NullOr(Stock),
  /** The day on which there will be more of it, which the store tells once it is sold out. */
  arrivesOn: Schema.NullOr(CalendarDate),
});
export type Supply = typeof Supply.Type;

export const ProductView = Schema.Struct({
  ...published,
  id: ProductId,
  status: ProductStatus,
  /** When its sale ends, or has ended, if somebody said so. */
  retirement: Schema.NullOr(Retirement),
  ...Supply.fields,
  /** How many wait for it, and for how many something is kept, which is off the stock already. */
  waits: Schema.Struct({ waiting: Schema.Int, kept: Schema.Int }),
});
export type ProductView = typeof ProductView.Type;

/** What one product, or all of them, bring in within a month: what is agreed for the services that run and are paid for again. */
const brought = {
  services: Schema.Int,
  /** In the default currency, by the rates of now. */
  income: Money,
};

export const ProductIncomes = Schema.Struct({
  income: Money,
  /** Those that bring in nothing are not here. */
  products: Schema.Array(Schema.Struct({ id: ProductId, ...brought })),
  /**
   * How much of it is for the options of each group. A service has one price for all that it has, so they count as they cost
   * now. Those that add nothing are not here.
   */
  optionGroups: Schema.Array(Schema.Struct({ id: OptionGroupId, income: Money })),
});
export type ProductIncomes = typeof ProductIncomes.Type;

/** How a product sells. */
export const ProductSales = Schema.Struct({
  ...brought,
  /** Each price at which somebody has it, the most frequent first. */
  prices: Schema.Array(
    Schema.Struct({
      /** What a period costs, before the discount of whoever has it. */
      price: Money,
      cycle: Recurring,
      /** Whether that is what it costs in the store now. */
      isListed: Schema.Boolean,
      ...brought,
    }),
  ),
  /** How many services began in each of the last twelve months, this one among them. */
  months: Schema.Array(Schema.Struct({ month: CalendarDate, services: Schema.Int })),
});
export type ProductSales = typeof ProductSales.Type;

/** How much what goes with a product is used. */
export const ProductMatches = Schema.Struct({
  /** How many services of the product run. */
  services: Schema.Int,
  /** How many of them have an add-on. Those that no service has are left out. */
  addons: Schema.Array(Schema.Struct({ id: ProductId, services: Schema.Int })),
  /** The first day of this year. */
  since: CalendarDate,
  /** How often services were changed to another product since then. Those that none was changed to are left out. */
  changes: Schema.Array(Schema.Struct({ id: ProductId, changes: Schema.Int })),
});
export type ProductMatches = typeof ProductMatches.Type;

/** A line in the list of products. */
export const ProductEntry = Schema.Struct({
  id: ProductId,
  place: Schema.NullOr(Place),
  name: TranslatedLine,
  kind: ProductKind,
  module: Schema.NullOr(PanelName),
  /** The package that it is at the panel, if it names one. */
  packageName: Schema.NullOr(Schema.String),
  /** The servers on which it is set up, of those that take new services. */
  servers: Schema.Array(Schema.Struct({ id: ServerId, name: Schema.String })),
  /** What it changes in the account of the service that it is for, if it does that instead of having one. */
  feature: Schema.NullOr(Schema.String),
  /** Whether there is nothing to set up. Without this, staff set up what has neither a panel nor a feature. */
  needsNothing: Schema.Boolean,
  /** Whether it makes keys for software. */
  isLicense: Schema.Boolean,
  /** The certificate that a service is for, as its supplier calls it. */
  certificate: Schema.NullOr(Schema.String),
  /** The products that it can be added to. */
  parents: Schema.Array(ProductId),
  payType: PayType,
  setup: Setup,
  /** What it costs in the default currency. */
  prices: Prices,
  /** What it costs in all others for which it has a price. */
  otherPrices: Prices,
  ...Taxable.fields,
  stock: Schema.NullOr(Schema.Int),
  status: ProductStatus,
  /** How many services of it run. */
  services: Schema.Int,
});
export type ProductEntry = typeof ProductEntry.Type;

/** What the list of products is asked. */
export const ProductFilter = Schema.Struct({
  /** Part of the name in any language, or of the name of the package. */
  search: Schema.optionalKey(OptionalLine),
  groupId: Schema.optionalKey(orAllBut(ProductGroupId)),
  status: Schema.optionalKey(ProductStatus),
  setup: Schema.optionalKey(orAllBut(Setup)),
  payType: Schema.optionalKey(orAllBut(PayType)),
});
export type ProductFilter = typeof ProductFilter.Type;

/** The products that the list has when it is asked this. Those that are sold with others have a list of their own. */
export const inList = (
  products: ReadonlyArray<ProductEntry>,
  { groupId, payType, search = "", setup, status }: ProductFilter,
): ReadonlyArray<ProductEntry> => {
  const sought = String.toLowerCase(String.trim(search));
  const has = (text: string | null | undefined) =>
    Predicate.isNotNullish(text) && String.includes(sought)(String.toLowerCase(text));
  return Array.filter(
    products,
    (product) =>
      product.place !== null &&
      isAsked(groupId, (one) => product.place?.groupId === one) &&
      (status === undefined || product.status === status) &&
      isAsked(setup, (one) => product.setup === one) &&
      isAsked(payType, (one) => product.payType === one) &&
      (has(product.packageName) || Array.some(languagesOf(product.name), (language) => has(product.name[language]))),
  );
};
