/** What is on sale, where it is set up, and what it costs. */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgEnum,
  primaryKey,
  snakeCase,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { Schema } from "effect";

import { ProductCommission } from "#domain/Affiliates";
import type { Amount } from "#domain/Amount";
import { BundlePart } from "#domain/Bundles";
import { Asked, Cost, Kind, PriceRule } from "#domain/Costs";
import { Cycle } from "#domain/Cycle";
import { Amounts, Discount } from "#domain/Discount";
import { Lookup, NameLetters } from "#domain/Extensions";
import type {
  AdminId,
  BundleId,
  CustomerGroupId,
  CostChangeId,
  ExtensionCategoryId,
  OptionGroupId,
  OptionId,
  OptionValueId,
  PictureId,
  PriceId,
  PriceSpanId,
  ProductGroupId,
  ProductId,
  PromotionId,
  ServerId,
  TaxClassId,
  TaxRuleId,
  TldFeeId,
  TldPriceId,
  TemplateId,
  TraitId,
  TrialId,
} from "#domain/Ids";
import { IncludedDomain } from "#domain/IncludedDomains";
import { LicenseTerms } from "#domain/Licenses";
import type { Quantity, Scheme, UnitPrice } from "#domain/Metering";
import { type GatewayName, ModuleName, type PanelName, type RegistrarName } from "#domain/Modules";
import { PackageLimits } from "#domain/Packages";
import type { PaidCycle } from "#domain/Prices";
import { Feature, type ProductPart } from "#domain/Products";
import { type PromotionCode, type PromotionRefusal, PromotionSubject } from "#domain/Promotions";
import type { Rate } from "#domain/Rate";
import { OwnFields } from "#domain/RegistryFields";
import { DaysAhead } from "#domain/Renewals";
import { noSearchTexts, SearchTexts } from "#domain/SearchTexts";
import { Filling, type Fingerprint, Storage } from "#domain/Servers";
import { CertificateOffer } from "#domain/SiteCertificates";
import type { TaxLevel } from "#domain/TaxRules";
import { type CountryCode, type CurrencyCode, type Email, type Extension, HostName, type Slug } from "#domain/Text";
import { MaybeLine, TranslatedLine, TranslatedNotes } from "#domain/Translated";
import { StepTaken, type TrialResult } from "#domain/Trials";
import {
  ExchangeBy,
  ExtensionLabel,
  Metric,
  OptionKind,
  PayType,
  ProductKind,
  ProductStatus,
  type PublishedProductStatus,
  Quantities,
  ServerCheck,
  Setup,
  Withdrawable,
} from "#domain/Vocabulary";

import type { KnownArea, KnownCountry } from "../../Places.ts";
import { address, day, id, instant, json, ownAmount, sealed } from "../columns.ts";
import { panels, registrars } from "./drivers.ts";
import { admins, mailTemplates, pictures } from "./system.ts";

export const cycle = pgEnum("cycle", Cycle.literals);
export const metric = pgEnum("metric", Metric.literals);
export const optionKind = pgEnum("option_kind", OptionKind.literals);
export const exchangeBy = pgEnum("exchange_by", ExchangeBy.literals);
export const payType = pgEnum("pay_type", PayType.literals);
export const productKind = pgEnum("product_kind", ProductKind.literals);
export const productStatus = pgEnum("product_status", ProductStatus.literals);
export const quantities = pgEnum("quantities", Quantities.literals);
export const serverCheck = pgEnum("server_check", ServerCheck.literals);
export const setup = pgEnum("setup", Setup.literals);
export const withdrawable = pgEnum("withdrawable", Withdrawable.literals);
export const costKind = pgEnum("cost_kind", Kind.literals);
export const extensionLabel = pgEnum("extension_label", ExtensionLabel.literals);

/**
 * A currency on offer. Its rate is what one unit of the default currency is
 * worth in it. Triggers see to it that one currency is the default, and that
 * the decimals of a currency stay as they are once amounts are in it.
 */
export const currencies = snakeCase.table(
  "currencies",
  {
    code: text().$type<CurrencyCode>().primaryKey(),
    decimals: integer().notNull(),
    rate: doublePrecision().notNull().default(1),
    isDefault: boolean().notNull().default(false),
    /** What one and the same amount is in each currency, as it was published last, for which day, and by whom. */
    published: doublePrecision(),
    publishedOn: day(),
    /** The source of a plugin. Without one it was the European Central Bank. */
    publishedBy: text().$type<ModuleName>(),
  },
  (t) => [
    uniqueIndex("currencies_one_default")
      .on(t.isDefault)
      .where(sql`${t.isDefault}`),
    check("currencies_code", sql`${t.code} ~ '^[A-Z]{3}$'`),
    check("currencies_decimals", sql`${t.decimals} between 0 and 4`),
    // Neither is what PostgreSQL holds to be more than any number: no end, and what is no number.
    check("currencies_rate", sql`${t.rate} > 0 and ${t.rate} < 'Infinity' and (${t.rate} = 1 or not ${t.isDefault})`),
    check("currencies_published", sql`${t.published} > 0 and ${t.published} < 'Infinity'`),
    check("currencies_published_whole", sql`num_nulls(${t.published}, ${t.publishedOn}) in (0, 2)`),
    check("currencies_published_by", sql`${t.publishedBy} is null or ${t.published} is not null`),
  ],
);

/**
 * What one unit of the default currency has been worth in each currency since a moment. Whenever one of the rates changes, a
 * trigger notes all of them, so that two of the same moment can be compared, whichever currency was the default then.
 */
export const currencyRates = snakeCase.table(
  "currency_rates",
  {
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code, { onDelete: "cascade" }),
    since: instant().notNull(),
    rate: doublePrecision().notNull(),
  },
  (t) => [primaryKey({ columns: [t.currency, t.since] })],
);

/** A section of the store. */
export const productGroups = snakeCase.table(
  "product_groups",
  {
    id: id<ProductGroupId>(),
    name: json(TranslatedLine).notNull(),
    slug: text().$type<Slug>().notNull(),
    headline: json(TranslatedNotes).notNull().default({}),
    /** What search engines show. */
    searchTexts: json(SearchTexts).notNull().default(noSearchTexts),
    hidden: boolean().notNull().default(false),
    position: integer().notNull().default(0),
  },
  (t) => [unique("product_groups_slug_taken").on(t.slug)],
);

/** Where services are set up, through the panel or hypervisor its module speaks to. */
export const servers = snakeCase.table(
  "servers",
  {
    id: id<ServerId>(),
    name: text().notNull(),
    module: text()
      .$type<PanelName>()
      .notNull()
      .references(() => panels.name),
    hostname: text().$type<HostName>().notNull(),
    ip: text().notNull().default(""),
    /** The module's own port if none is given. */
    port: integer(),
    /** Whether its certificate must be valid. */
    verified: boolean().notNull().default(true),
    /** Where it need not be, the certificate that staff trust, as wsctl takes no other. */
    fingerprint: text().$type<Fingerprint>(),
    /** Empty if the secret is a key that lets wsctl in by itself. Which panels have such keys their drivers say. */
    username: text().notNull(),
    secret: sealed("server").notNull(),
    /** Whether it has let wsctl in since staff last said where it is and how. */
    isLetIn: boolean().notNull().default(false),
    nameservers: json(Schema.Array(HostName)).notNull(),
    maxAccounts: integer(),
    /** In percent of what it has. */
    maxStorage: integer(),
    disabled: boolean().notNull().default(false),
    groupName: text().notNull().default(""),
    location: text().notNull().default(""),
    monthlyCost: ownAmount(),
    /** Customers do not see the server among the others without one. */
    publicName: text().notNull().default(""),
    statusUrl: address(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.module),
    check("servers_fingerprint", sql`not ${t.verified} or ${t.fingerprint} is null`),
    check("servers_port", sql`${t.port} between 1 and 65535`),
    check("servers_max_accounts", sql`${t.maxAccounts} >= 0`),
    check("servers_max_storage", sql`${t.maxStorage} between 1 and 100`),
    check("servers_monthly_cost", sql`${t.monthlyCost} >= 0`),
  ],
);

export const filling = pgEnum("filling", Filling.literals);

/** How the servers of a group take new services. A group without a row here fills the emptiest first. */
export const serverGroups = snakeCase.table(
  "server_groups",
  {
    name: text().primaryKey(),
    filling: filling().notNull(),
    /** The server that took the latest service, after which the next one comes in turn. */
    latestServerId: uuid()
      .$type<ServerId>()
      .references(() => servers.id, { onDelete: "set null" }),
  },
  (t) => [check("server_groups_name", sql`${t.name} <> ''`)],
);

/** What is asked of each server whether it answers, and what came of it as soon as that is known. */
export const serverChecks = snakeCase.table(
  "server_checks",
  {
    serverId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    check: serverCheck().notNull(),
    isAnswering: boolean(),
    /** When that began. */
    since: instant(),
    /** Whether there is an issue about that it does not answer, so that no other one is begun for it. */
    hasIssue: boolean().notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.serverId, t.check] }),
    check("server_checks_since", sql`(${t.isAnswering} is null) = (${t.since} is null)`),
  ],
);

/**
 * How often a server took connections in each half hour of the last day, and how often it did not. The half hours are
 * counted from 1970 on.
 */
export const serverSoundings = snakeCase.table(
  "server_soundings",
  {
    serverId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    check: serverCheck().notNull(),
    slot: integer().notNull(),
    answered: integer().notNull(),
    missed: integer().notNull(),
    /** When it was asked the last time, and how many milliseconds that took. */
    at: instant().notNull(),
    took: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.serverId, t.check, t.slot] })],
);

/** What servers have told about themselves. One that does not answer has no row. */
export const serverVitals = snakeCase.table(
  "server_vitals",
  {
    serverId: uuid()
      .$type<ServerId>()
      .primaryKey()
      .references(() => servers.id, { onDelete: "cascade" }),
    load: doublePrecision().notNull(),
    startedAt: instant().notNull(),
    storage: json(Storage),
  },
  (t) => [check("server_vitals_load", sql`${t.load} >= 0`)],
);

/** How many differences the last comparison found between the accounts of a server and the services here. */
export const accountChecks = snakeCase.table(
  "account_checks",
  {
    serverId: uuid()
      .$type<ServerId>()
      .primaryKey()
      .references(() => servers.id, { onDelete: "cascade" }),
    at: instant().notNull(),
    accounts: integer().notNull(),
    /** Those that no service here stands for, which take room as well. */
    others: integer().notNull(),
    differences: integer().notNull(),
  },
  (t) => [check("account_checks_counts", sql`${t.accounts} >= 0 AND ${t.others} >= 0 AND ${t.differences} >= 0`)],
);

/** The packages of each server with what they hold, as its panel last told. */
export const serverPackages = snakeCase.table(
  "server_packages",
  {
    serverId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: text().notNull(),
    limits: json(PackageLimits).notNull(),
  },
  (t) => [primaryKey({ columns: [t.serverId, t.name] })],
);

/** What is on sale. An add-on is a product that has no place in the store and is sold with others. */
export const products = snakeCase.table(
  "products",
  {
    id: id<ProductId>(),
    /** Where it stands in the store: the section, and the address there. */
    groupId: uuid()
      .$type<ProductGroupId>()
      .references(() => productGroups.id),
    slug: text().$type<Slug>(),
    name: json(TranslatedLine).notNull(),
    /** What it is in one line, and what sets it apart from the others of its section. */
    tagline: json(MaybeLine).notNull().default({}),
    label: json(MaybeLine).notNull().default({}),
    description: json(TranslatedNotes).notNull().default({}),
    pictureId: uuid()
      .$type<PictureId>()
      .references(() => pictures.id, { onDelete: "set null" }),
    /** What search engines show. */
    searchTexts: json(SearchTexts).notNull().default(noSearchTexts),
    kind: productKind().notNull(),
    /** The panel that sets it up. Without one staff do, unless it says that there is nothing to do. */
    module: text()
      .$type<PanelName>()
      .references(() => panels.name),
    /** What the module is told, by its schema. */
    moduleSettings: json(Schema.Json).notNull().default({}),
    serverGroup: text().notNull().default(""),
    /** What an add-on sets at the account of the service that it is for, if it has no account of its own. */
    feature: json(Feature),
    /** Whether there is nothing to set up, so that nobody has to do anything for it. */
    needsNothing: boolean().notNull().default(false),
    /** What is said of the licenses that it makes, if it makes any. Then there is nothing else to set up. */
    license: json(LicenseTerms),
    /** The certificate that a service is for, as its supplier sells it. Its customer says for which names. */
    certificate: json(Schema.Struct({ supplier: ModuleName, offer: CertificateOffer })),
    /** Whether the service that it is for is suspended as well as long as it is not paid. */
    suspendsParent: boolean().notNull().default(false),
    payType: payType().notNull(),
    /** The last day on which the store says by how much it is cheaper than before. */
    reducedUntil: day(),
    /** The only ways in which it is paid. Without any it is every one. */
    ways: text().$type<GatewayName>().array().notNull().default([]),
    quantities: quantities().notNull().default("one"),
    setup: setup().notNull(),
    requireDomain: boolean().notNull().default(false),
    /** The name below which its customers can choose a temporary address. */
    temporaryUnder: text().$type<HostName>(),
    /** Which name servers lead to it, if not those of its server. */
    nameservers: json(Schema.Array(HostName)).notNull().default([]),
    /** How many are left; no limit if there is no number. */
    stock: integer(),
    /** The day on which there will be more of it, once it is sold out. */
    arrivesOn: day(),
    taxable: boolean().notNull().default(true),
    /** What it is taxed as, if not as everything else. */
    taxClassId: uuid()
      .$type<TaxClassId>()
      .references(() => taxClasses.id),
    /** For how long a private customer can withdraw from a contract about it, if they can. */
    withdrawable: withdrawable().notNull().default("throughout"),
    /** The domain that comes with it at no extra cost. */
    includedDomain: json(IncludedDomain),
    status: productStatus().notNull().default("listed"),
    /** The first day on which nobody can order it any more, and what its address in the store leads to from then on. */
    retiresOn: day(),
    replacementId: uuid()
      .$type<ProductId>()
      .references((): AnyPgColumn => products.id, { onDelete: "set null" }),
    /** The day of the month on which everyone is billed, if it is the same one. */
    billingDay: integer(),
    /** If the first period has fewer days than this, the next one is charged with it. */
    chargeNextDays: integer().notNull().default(0),
    /** What welcomes the customer to it, if not the usual message. */
    welcomeTemplateId: uuid()
      .$type<TemplateId>()
      .references(() => mailTemplates.id),
    /** After how many periods it is paid for in full; never without a number. */
    periods: integer(),
    /** How early customers can renew it, if not as early as the settings say. */
    renewAhead: json(DaysAhead),
    /** After how many days it ends by itself; never without a number. */
    termDays: integer(),
    /** What the customer reads when it has ended, if not the usual message. */
    farewellTemplateId: uuid()
      .$type<TemplateId>()
      .references(() => mailTemplates.id),
    position: integer().notNull().default(0),
    /** What affiliates earn with it, if not what they earn with the others. */
    commission: json(ProductCommission),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    unique("products_slug_taken").on(t.slug),
    // What belongs to a product as one of its section goes by both.
    unique().on(t.id, t.groupId),
    index().on(t.groupId),
    check("products_place", sql`num_nonnulls(${t.groupId}, ${t.slug}) <> 1`),
    check("products_feature", sql`${t.feature} is null or (${t.module} is null and ${t.groupId} is null)`),
    check("products_nothing", sql`not ${t.needsNothing} or (${t.module} is null and ${t.feature} is null)`),
    check("products_license", sql`${t.license} is null or ${t.needsNothing}`),
    check("products_certificate", sql`${t.certificate} is null or ${t.needsNothing}`),
    check("products_in_stock", sql`${t.stock} >= 0`),
    check("products_billing_day", sql`${t.billingDay} between 1 and 31`),
    check("products_charge_next_days", sql`${t.chargeNextDays} >= 0`),
    check("products_periods", sql`${t.periods} is null or (${t.periods} >= 1 and ${t.payType} = 'recurring')`),
    check("products_renew_ahead", sql`${t.renewAhead} is null or ${t.payType} = 'recurring'`),
    check("products_term_days", sql`${t.termDays} >= 1`),
    check(
      "products_replacement",
      sql`${t.replacementId} is null or (${t.replacementId} <> ${t.id} and ${t.retiresOn} is not null)`,
    ),
  ],
);

/** What the products of a section are compared by, such as their storage. */
export const traits = snakeCase.table(
  "traits",
  {
    id: id<TraitId>(),
    groupId: uuid()
      .$type<ProductGroupId>()
      .notNull()
      .references(() => productGroups.id, { onDelete: "cascade" }),
    /** The usual one is not written down. */
    name: json(MaybeLine).notNull(),
    /** The limit of its package that says how much a product has of it. */
    measure: text().$type<Metric>(),
    position: integer().notNull(),
  },
  (t) => [
    unique().on(t.id, t.groupId),
    index().on(t.groupId),
    check("traits_named", sql`${t.measure} is not null or ${t.name} <> '{}'`),
  ],
);

/** What a product has of the traits of its section, and of no other one. */
export const productTraits = snakeCase.table(
  "product_traits",
  {
    productId: uuid().$type<ProductId>().notNull(),
    traitId: uuid().$type<TraitId>().notNull(),
    groupId: uuid().$type<ProductGroupId>().notNull(),
    /** How much it has of it. Without a text it simply has it. */
    value: json(MaybeLine).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.traitId] }),
    index().on(t.traitId),
    foreignKey({ columns: [t.productId, t.groupId], foreignColumns: [products.id, products.groupId] }).onDelete(
      "cascade",
    ),
    foreignKey({ columns: [t.traitId, t.groupId], foreignColumns: [traits.id, traits.groupId] }).onDelete("cascade"),
  ],
);

/** What a part of a product is to be once somebody publishes it. */
export const productDrafts = snakeCase.table(
  "product_drafts",
  {
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    part: text().$type<ProductPart>().notNull(),
    /** Some parts can be without a value, which is `null` here as well. */
    value: json(Schema.Json),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    changedAt: instant().notNull(),
    /** When it is published by itself, and who wanted that. */
    publishAt: instant(),
    publisherId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.part] }),
    index().on(t.adminId),
    index().on(t.publisherId),
    index().on(t.publishAt),
  ],
);

/** Products as they once were, with all of their parts each time. One that was never published has none. */
export const productVersions = snakeCase.table(
  "product_versions",
  {
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    status: productStatus().$type<PublishedProductStatus>().notNull(),
    /** Those that are different from the version before. */
    parts: text().$type<ProductPart>().array().notNull(),
    value: json(Schema.Json).notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    publishedAt: instant().notNull(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.number] }), index().on(t.adminId)],
);

/** Accounts that were set up to try a product. The records of the last ones stay when the accounts are gone. */
export const productTrials = snakeCase.table(
  "product_trials",
  {
    id: id<TrialId>(),
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    /** Neither the product nor the server is deleted while an account may be there. */
    serverId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    /** What the product said to the panel then, so that the account can be deleted whatever it says now. */
    moduleSettings: json(Schema.Json).notNull(),
    options: json(Schema.Record(Schema.String, Schema.String)).notNull(),
    domain: text().$type<HostName>().notNull(),
    username: text().notNull(),
    /** Sealed, and forgotten together with the account. */
    password: sealed("service"),
    moduleData: json(Schema.Record(Schema.String, Schema.String)).notNull().default({}),
    steps: json(Schema.Array(StepTaken)).notNull().default([]),
    startedAt: instant().notNull(),
    result: text().$type<TrialResult>(),
    /** When the account is to be deleted, until that is ordered. */
    endsAt: instant(),
    /** Since when nothing is left at the server. */
    goneAt: instant(),
  },
  (t) => [
    index().on(t.productId, t.startedAt),
    index().on(t.serverId),
    index().on(t.adminId),
    index()
      .on(t.endsAt)
      .where(sql`${t.endsAt} is not null`),
  ],
);

/** The products a product may be exchanged for. */
export const productUpgrades = snakeCase.table(
  "product_upgrades",
  {
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    upgradeId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    by: exchangeBy().notNull().default("customer"),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.upgradeId] }),
    check("product_upgrades_other", sql`${t.productId} <> ${t.upgradeId}`),
  ],
);

/** The products that can be had with a product. */
export const productAddons = snakeCase.table(
  "product_addons",
  {
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    addonId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Whether the store shows it while the product is ordered. */
    atOrder: boolean().notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.addonId] }),
    index().on(t.addonId),
    check("product_addons_other", sql`${t.productId} <> ${t.addonId}`),
  ],
);

/** The products that the store shows beside a product, as they go well with it. */
export const productRecommendations = snakeCase.table(
  "product_recommendations",
  {
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    recommendedId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    /** Why, as customers read it. */
    reason: json(MaybeLine).notNull().default({}),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.recommendedId] }),
    index().on(t.recommendedId),
    check("product_recommendations_other", sql`${t.productId} <> ${t.recommendedId}`),
  ],
);

/** Configurable options that some products share. */
export const optionGroups = snakeCase.table("option_groups", {
  id: id<OptionGroupId>(),
  name: json(TranslatedLine).notNull(),
  description: json(TranslatedNotes).notNull().default({}),
});

export const optionGroupProducts = snakeCase.table(
  "option_group_products",
  {
    groupId: uuid()
      .$type<OptionGroupId>()
      .notNull()
      .references(() => optionGroups.id, { onDelete: "cascade" }),
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.productId] }), index().on(t.productId)],
);

export const options = snakeCase.table(
  "options",
  {
    id: id<OptionId>(),
    groupId: uuid()
      .$type<OptionGroupId>()
      .notNull()
      .references(() => optionGroups.id, { onDelete: "cascade" }),
    name: json(TranslatedLine).notNull(),
    kind: optionKind().notNull(),
    minimum: integer().notNull().default(0),
    maximum: integer(),
    step: integer().notNull().default(1),
    /** What a quantity counts. */
    unit: json(MaybeLine).notNull().default({}),
    /** Whether a service that has some of a quantity can only get more. */
    onlyMore: boolean().notNull().default(false),
    /** The name under which the module gets the choice. */
    moduleKey: text().notNull().default(""),
    hidden: boolean().notNull().default(false),
    position: integer().notNull().default(0),
  },
  (t) => [
    index().on(t.groupId),
    check(
      "options_quantities",
      sql`${t.minimum} >= 0 and (${t.maximum} is null or ${t.maximum} >= ${t.minimum}) and ${t.step} >= 1`,
    ),
  ],
);

export const optionValues = snakeCase.table(
  "option_values",
  {
    id: id<OptionValueId>(),
    optionId: uuid()
      .$type<OptionId>()
      .notNull()
      .references(() => options.id, { onDelete: "cascade" }),
    name: json(TranslatedLine).notNull(),
    moduleValue: text().notNull().default(""),
    hidden: boolean().notNull().default(false),
    position: integer().notNull().default(0),
  },
  (t) => [index().on(t.optionId)],
);

/** What one product or option value costs in a currency and cycle. That of a quantity is for one unit. */
export const prices = snakeCase.table(
  "prices",
  {
    id: id<PriceId>(),
    productId: uuid()
      .$type<ProductId>()
      .references(() => products.id, { onDelete: "cascade" }),
    valueId: uuid()
      .$type<OptionValueId>()
      .references(() => optionValues.id, { onDelete: "cascade" }),
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code),
    cycle: cycle().$type<PaidCycle>().notNull(),
    price: bigint({ mode: "number" }).$type<Amount>().notNull(),
    setupFee: bigint({ mode: "number" }).$type<Amount>().notNull(),
    /** Written by hand, so that it does not follow the exchange rates. */
    isFixed: boolean().notNull().default(false),
  },
  (t) => [
    unique().on(t.productId, t.currency, t.cycle),
    unique().on(t.valueId, t.currency, t.cycle),
    check("prices_owner", sql`num_nonnulls(${t.productId}, ${t.valueId}) = 1`),
    check("prices_not_free", sql`${t.cycle} <> 'free'`),
    check("prices_not_negative", sql`${t.price} >= 0 and ${t.setupFee} >= 0`),
  ],
);

/** What products have cost in the store. What nobody could buy is not here, and what still holds has no end. */
export const priceSpans = snakeCase.table(
  "price_spans",
  {
    id: id<PriceSpanId>(),
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code, { onDelete: "cascade" }),
    cycle: cycle().$type<PaidCycle>().notNull(),
    price: bigint({ mode: "number" }).$type<Amount>().notNull(),
    since: instant().notNull(),
    until: instant(),
  },
  (t) => [
    uniqueIndex()
      .on(t.productId, t.currency, t.cycle)
      .where(sql`${t.until} is null`),
    index().on(t.productId, t.currency, t.since),
    check("price_spans_order", sql`${t.until} > ${t.since}`),
  ],
);

/** What a product costs by how much of something is used: how that is counted. */
export const usageTerms = snakeCase.table(
  "usage_terms",
  {
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    metric: metric().notNull(),
    included: bigint({ mode: "number" }).$type<Quantity>().notNull(),
    scheme: text().$type<Scheme>().notNull(),
    /** The day on which it began to cost something. What runs already is metered from the month after that. */
    introducedOn: day().notNull(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.metric] }), check("usage_terms_included", sql`${t.included} >= 0`)],
);

/** What a unit costs from a quantity on. */
export const usagePrices = snakeCase.table(
  "usage_prices",
  {
    productId: uuid().$type<ProductId>().notNull(),
    metric: metric().notNull(),
    fromQuantity: bigint({ mode: "number" }).$type<Quantity>().notNull(),
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code),
    price: bigint({ mode: "number" }).$type<UnitPrice>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.metric, t.fromQuantity, t.currency] }),
    foreignKey({
      columns: [t.productId, t.metric],
      foreignColumns: [usageTerms.productId, usageTerms.metric],
    }).onDelete("cascade"),
    check("usage_prices_not_negative", sql`${t.fromQuantity} >= 0 and ${t.price} >= 0`),
  ],
);

/** What holds for several customers alike, such as a discount. */
export const customerGroups = snakeCase.table(
  "customer_groups",
  {
    id: id<CustomerGroupId>(),
    name: text().notNull(),
    discount: bigint({ mode: "number" }).$type<Rate>().notNull(),
    hourlyRate: ownAmount(),
    taxExempt: boolean().notNull().default(false),
    chargeExempt: boolean().notNull().default(false),
    noticeExempt: boolean().notNull().default(false),
    lateFeeExempt: boolean().notNull().default(false),
    overdueExempt: boolean().notNull().default(false),
    separateInvoices: boolean().notNull().default(false),
    separateLines: boolean().notNull().default(false),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    unique("customer_groups_name_taken").on(t.name),
    check("customer_groups_discount", sql`${t.discount} between 0 and 100000`),
    check("customer_groups_hourly_rate", sql`${t.hourlyRate} >= 0`),
  ],
);

/** A domain extension on sale. */
export const tlds = snakeCase.table(
  "tlds",
  {
    tld: text().$type<Extension>().primaryKey(),
    /** The module that registers its domains; staff do if there is none. */
    registrar: text()
      .$type<RegistrarName>()
      .references(() => registrars.name),
    /** Who gets a mail with what is to be done for its domains without a registrar, if the staff do not do it. */
    ordersTo: text().$type<Email>(),
    /** Whether customers can get domains with it. Those that they have are renewed either way. */
    isOnSale: boolean().notNull().default(true),
    authCodeRequired: boolean().notNull().default(true),
    /** Whether a domain waits until its order is accepted, beside its payment. */
    acceptanceRequired: boolean().notNull().default(false),
    /** How long an expired domain can still be renewed, and after that be bought back. Without a number it is as usual. */
    graceDays: integer(),
    redemptionDays: integer(),
    /** From how many days before its expiry a domain can be renewed by its customer. Without a number it is as usual. */
    renewDaysBefore: integer(),
    /** How many characters names have before the extension, to be registered. */
    shortest: integer().notNull().default(1),
    longest: integer().notNull().default(63),
    letters: json(NameLetters),
    /** Where wsctl asks about names itself. Without it, IANA's list of RDAP servers says where. */
    lookup: json(Lookup),
    /** Which name servers its domains get, if not those of the settings. */
    nameservers: json(Schema.Array(HostName)).notNull().default([]),
    /** What the operator asks for its domains, beside what the registrar does. */
    questions: json(OwnFields).notNull().default([]),
    label: extensionLabel(),
    /** What its domains are taxed as, if not as everything else. */
    taxClassId: uuid()
      .$type<TaxClassId>()
      .references(() => taxClasses.id),
    /** What a year costs the operator, as long as no registrar says so. */
    cost: ownAmount(),
    /** How its prices are made from what it costs. Without a rule they are set by hand. */
    rule: json(PriceRule),
    position: integer().notNull().default(0),
  },
  (t) => [
    check("tlds_cost", sql`${t.cost} >= 0`),
    check("tlds_days", sql`least(${t.graceDays}, ${t.redemptionDays}, ${t.renewDaysBefore}) >= 0`),
    check("tlds_lengths", sql`1 <= ${t.shortest} and ${t.shortest} <= ${t.longest} and ${t.longest} <= 63`),
  ],
);

/** What extensions have in common, such as a country. Customers look for extensions by it. */
export const extensionCategories = snakeCase.table("extension_categories", {
  id: id<ExtensionCategoryId>(),
  name: json(TranslatedLine).notNull(),
  position: integer().notNull().default(0),
});

export const tldCategories = snakeCase.table(
  "tld_categories",
  {
    tld: text()
      .$type<Extension>()
      .notNull()
      .references(() => tlds.tld, { onDelete: "cascade" }),
    categoryId: uuid()
      .$type<ExtensionCategoryId>()
      .notNull()
      .references(() => extensionCategories.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.tld, t.categoryId] }), index().on(t.categoryId)],
);

/** What a domain costs for a number of years. Without a price it is not offered. */
export const tldPrices = snakeCase.table(
  "tld_prices",
  {
    id: id<TldPriceId>(),
    tld: text()
      .$type<Extension>()
      .notNull()
      .references(() => tlds.tld, { onDelete: "cascade" }),
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code),
    years: integer().notNull(),
    /** The group whose customers it is for; everyone if there is none. */
    groupId: uuid()
      .$type<CustomerGroupId>()
      .references(() => customerGroups.id, { onDelete: "cascade" }),
    register: bigint({ mode: "number" }).$type<Amount>(),
    transfer: bigint({ mode: "number" }).$type<Amount>(),
    renew: bigint({ mode: "number" }).$type<Amount>(),
  },
  (t) => [
    unique().on(t.tld, t.currency, t.years, t.groupId).nullsNotDistinct(),
    index().on(t.groupId),
    check("tld_prices_years", sql`${t.years} between 1 and 10`),
    check("tld_prices_not_negative", sql`least(${t.register}, ${t.transfer}, ${t.renew}) >= 0`),
  ],
);

/** What is charged for the domains of an extension beside their years. `DomainFees` says what it means if there is none. */
export const tldFees = snakeCase.table(
  "tld_fees",
  {
    id: id<TldFeeId>(),
    tld: text()
      .$type<Extension>()
      .notNull()
      .references(() => tlds.tld, { onDelete: "cascade" }),
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code),
    /** The group whose customers it is for; everyone if there is none. */
    groupId: uuid()
      .$type<CustomerGroupId>()
      .references(() => customerGroups.id, { onDelete: "cascade" }),
    idProtection: bigint({ mode: "number" }).$type<Amount>(),
    records: bigint({ mode: "number" }).$type<Amount>(),
    forwards: bigint({ mode: "number" }).$type<Amount>(),
    grace: bigint({ mode: "number" }).$type<Amount>(),
    redemption: bigint({ mode: "number" }).$type<Amount>(),
  },
  (t) => [
    unique().on(t.tld, t.currency, t.groupId).nullsNotDistinct(),
    index().on(t.groupId),
    check(
      "tld_fees_not_negative",
      sql`least(${t.idProtection}, ${t.records}, ${t.forwards}, ${t.grace}, ${t.redemption}) >= 0`,
    ),
  ],
);

/** What a registrar asked for an extension the last time, whether or not it is sold here. */
export const registrarCosts = snakeCase.table(
  "registrar_costs",
  {
    registrar: text()
      .$type<RegistrarName>()
      .notNull()
      .references(() => registrars.name),
    tld: text().$type<Extension>().notNull(),
    costs: json(Asked).notNull(),
  },
  (t) => [primaryKey({ columns: [t.registrar, t.tld] })],
);

/** When a registrar told its costs the last time, whether or not there was anything new. */
export const costReadings = snakeCase.table("cost_readings", {
  registrar: text()
    .$type<RegistrarName>()
    .primaryKey()
    .references(() => registrars.name),
  readAt: instant().notNull(),
});

/** What was left at a registrar when it told that the last time. */
export const registrarBalances = snakeCase.table("registrar_balances", {
  registrar: text()
    .$type<RegistrarName>()
    .primaryKey()
    .references(() => registrars.name),
  balance: json(Cost).notNull(),
  readAt: instant().notNull(),
});

/** A cost that a registrar has changed. What it tells for the first time is no change. */
export const costChanges = snakeCase.table(
  "cost_changes",
  {
    id: id<CostChangeId>(),
    registrar: text()
      .$type<RegistrarName>()
      .notNull()
      .references(() => registrars.name),
    tld: text().$type<Extension>().notNull(),
    kind: costKind().notNull(),
    /** Nothing if it was not offered. */
    before: json(Cost),
    after: json(Cost),
    changedAt: instant().notNull(),
  },
  (t) => [index().on(t.registrar, t.tld)],
);

/** A discount for a code. How often it was used is the number of orders that name it. */
export const promotions = snakeCase.table(
  "promotions",
  {
    id: id<PromotionId>(),
    code: text().$type<PromotionCode>().notNull(),
    discount: json(Discount).notNull(),
    /** Whether renewals are discounted too, and how many if not all of them. */
    recurring: boolean().notNull().default(false),
    renewals: integer(),
    /** What it lowers the price of. */
    subject: json(PromotionSubject).notNull().default({ _tag: "Products" }),
    /** The cycles it is for; none means all. */
    cycles: json(Schema.Array(Cycle)).notNull(),
    /** What the order has to cost at least. */
    minimum: json(Amounts),
    /** Whether it is enough to have one of those in `promotion_needs` already. */
    needsPresent: boolean().notNull().default(false),
    startsOn: day(),
    endsOn: day(),
    maxUses: integer(),
    oncePerCustomer: boolean().notNull().default(false),
    newCustomersOnly: boolean().notNull().default(false),
    presentCustomersOnly: boolean().notNull().default(false),
    /** Whether staff have ended it before its last day. */
    isStopped: boolean().notNull().default(false),
    notes: text().notNull().default(""),
  },
  (t) => [
    unique("promotions_code_taken").on(t.code),
    check("promotions_code_upper", sql`${t.code} = upper(${t.code})`),
    check("promotions_dates", sql`${t.endsOn} >= ${t.startsOn}`),
    check("promotions_limits", sql`coalesce(${t.renewals} > 0, true) and coalesce(${t.maxUses} > 0, true)`),
  ],
);

/** How often the code of a promotion did not count, and why. It stands apart from them, as strangers bring it about. */
export const promotionRefusals = snakeCase.table(
  "promotion_refusals",
  {
    promotionId: uuid()
      .$type<PromotionId>()
      .notNull()
      .references(() => promotions.id, { onDelete: "cascade" }),
    rule: text().$type<PromotionRefusal>().notNull(),
    times: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.promotionId, t.rule] })],
);

/** The products a promotion is for; none means all. A product is not deleted as long as one is for it. */
export const promotionProducts = snakeCase.table(
  "promotion_products",
  {
    promotionId: uuid()
      .$type<PromotionId>()
      .notNull()
      .references(() => promotions.id, { onDelete: "cascade" }),
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
  },
  (t) => [primaryKey({ columns: [t.promotionId, t.productId] })],
);

/** The products of which one has to be in the same order. None of them is deleted as long as a promotion asks for it. */
export const promotionNeeds = snakeCase.table(
  "promotion_needs",
  {
    promotionId: uuid()
      .$type<PromotionId>()
      .notNull()
      .references(() => promotions.id, { onDelete: "cascade" }),
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
  },
  (t) => [primaryKey({ columns: [t.promotionId, t.productId] })],
);

/** The groups of customers that a promotion is for; none means all. A group is not deleted as long as one is for it. */
export const promotionGroups = snakeCase.table(
  "promotion_groups",
  {
    promotionId: uuid()
      .$type<PromotionId>()
      .notNull()
      .references(() => promotions.id, { onDelete: "cascade" }),
    groupId: uuid()
      .$type<CustomerGroupId>()
      .notNull()
      .references(() => customerGroups.id),
  },
  (t) => [primaryKey({ columns: [t.promotionId, t.groupId] })],
);

/** Products and domains that are sold together. How often they were is in `order_bundles`. */
export const bundles = snakeCase.table(
  "bundles",
  {
    id: id<BundleId>(),
    slug: text().$type<Slug>().notNull(),
    name: json(TranslatedLine).notNull(),
    description: json(TranslatedNotes).notNull(),
    /** The section of the store in which it is offered. A section is not deleted as long as a bundle is in it. */
    groupId: uuid()
      .$type<ProductGroupId>()
      .references(() => productGroups.id),
    parts: json(Schema.Array(BundlePart)).notNull(),
    sums: json(Amounts),
    recurring: boolean().notNull(),
    startsOn: day(),
    endsOn: day(),
    maxUses: integer(),
    /** Whether staff have ended it before its last day. */
    isStopped: boolean().notNull().default(false),
  },
  (t) => [
    unique("bundles_slug_taken").on(t.slug),
    index().on(t.groupId),
    check("bundles_dates", sql`${t.endsOn} >= ${t.startsOn}`),
    check("bundles_limits", sql`coalesce(${t.maxUses} > 0, true)`),
  ],
);

/** The products and add-ons in the parts of a bundle. None of them is deleted as long as it is in one. */
export const bundleProducts = snakeCase.table(
  "bundle_products",
  {
    bundleId: uuid()
      .$type<BundleId>()
      .notNull()
      .references(() => bundles.id, { onDelete: "cascade" }),
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
  },
  (t) => [primaryKey({ columns: [t.bundleId, t.productId] }), index().on(t.productId)],
);

/** What is taxed alike, by the code that authorities know it by. It stays as long as anything is of it. */
export const taxClasses = snakeCase.table(
  "tax_classes",
  {
    id: id<TaxClassId>(),
    name: text().notNull(),
    code: text().notNull().default(""),
    /** By what a service for sales taxes knows what is of the class. */
    serviceCode: text().notNull().default(""),
  },
  (t) => [uniqueIndex("tax_classes_name_taken").on(sql`lower(${t.name})`)],
);

/** A tax of a region. Without a country or an area it is for any. */
export const taxRules = snakeCase.table(
  "tax_rules",
  {
    id: id<TaxRuleId>(),
    level: integer().$type<TaxLevel>().notNull(),
    name: json(TranslatedLine).notNull(),
    /** What it is for, if not for everything. */
    taxClassId: uuid()
      .$type<TaxClassId>()
      .references(() => taxClasses.id, { onDelete: "cascade" }),
    country: text().$type<KnownCountry>(),
    /** The area of an address, by its code where its country has a list of them. */
    area: text().$type<KnownArea>(),
    rate: bigint({ mode: "number" }).$type<Rate>().notNull(),
    /** The member state of the European Union whose published rate it has. Without one, somebody has entered the rate. */
    follows: text().$type<CountryCode>(),
    /** Whether it is the tax of India, which goes to the union, a state or both by where the buyer is. */
    divided: boolean().notNull().default(false),
    /** Whether a service is asked for the rate of each address. Until it has answered, that of the rule counts. */
    asked: boolean().notNull().default(false),
  },
  (t) => [
    uniqueIndex("tax_rules_region_taken").on(
      t.level,
      sql`coalesce(${t.taxClassId}::text, '')`,
      sql`coalesce(${t.country}, '')`,
      sql`lower(coalesce(${t.area}, ''))`,
    ),
    check("tax_rules_level", sql`${t.level} in (1, 2)`),
    check("tax_rules_rate", sql`${t.rate} >= 0`),
    check("tax_rules_area_needs_country", sql`${t.area} is null or ${t.country} is not null`),
    check("tax_rules_follows_state", sql`${t.follows} is null or ${t.area} is null`),
    check(
      "tax_rules_divided",
      sql`not ${t.divided} or (${t.country} is not null and ${t.country} = 'IN' and ${t.area} is null and ${t.level} = 1 and ${t.follows} is null)`,
    ),
    check(
      "tax_rules_asked",
      sql`not ${t.asked} or (${t.country} is not null and ${t.level} = 1 and ${t.follows} is null and not ${t.divided})`,
    ),
  ],
);

/**
 * What a server or a registrar has and no customer does, such as the account of the operator, so that staff are not asked
 * again whose it is.
 */
export const putAside = snakeCase.table(
  "put_aside",
  {
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    serverId: uuid()
      .$type<ServerId>()
      .references(() => servers.id, { onDelete: "cascade" }),
    registrar: text()
      .$type<RegistrarName>()
      .references(() => registrars.name, { onDelete: "cascade" }),
    /** The ID of an account at its server, or the name of a domain. */
    name: text().notNull(),
  },
  (t) => [
    unique("put_aside_once").on(t.serverId, t.registrar, t.name).nullsNotDistinct(),
    index().on(t.registrar),
    check("put_aside_somewhere", sql`num_nonnulls(${t.serverId}, ${t.registrar}) = 1`),
  ],
);
