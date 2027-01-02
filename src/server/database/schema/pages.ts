/** The pages that the operator writes, and which terms of service customers have accepted. */
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, snakeCase, text, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import type {
  AcceptanceId,
  AdminId,
  CustomerId,
  OrderId,
  OwnPageId,
  PageVersionId,
  QuoteId,
  UserId,
} from "#domain/Ids";
import type { Language } from "#domain/Language";
import { PageTexts, PageUse } from "#domain/OwnPages";
import type { Slug } from "#domain/Text";

import { id, instant, json } from "../columns.ts";
import { customers, users } from "./customers.ts";
import { orders, quotes } from "./sales.ts";
import { admins } from "./system.ts";

const texts = () => ({
  title: json(PageTexts.fields.title).notNull(),
  blocks: json(PageTexts.fields.blocks).notNull(),
  searchTexts: json(PageTexts.fields.searchTexts).notNull(),
});

export const ownPages = snakeCase.table(
  "own_pages",
  {
    id: id<OwnPageId>(),
    slug: text().$type<Slug>().notNull(),
    use: json(PageUse).notNull(),
    // As staff write them. Readers have those of the newest version.
    ...texts(),
    savedAt: instant().notNull(),
    /** Whether readers see it. */
    isShown: boolean().notNull().default(false),
  },
  (t) => [
    unique("own_pages_slug_taken").on(t.slug),
    // Nobody would know which of two are the terms.
    uniqueIndex("own_pages_use_taken")
      .on(sql`(${t.use}->>'_tag')`)
      .where(sql`${t.use}->>'_tag' <> 'Ordinary'`),
  ],
);

/** What a page has said from some moment on. */
export const pageVersions = snakeCase.table(
  "page_versions",
  {
    id: id<PageVersionId>(),
    pageId: uuid()
      .$type<OwnPageId>()
      .notNull()
      .references(() => ownPages.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    ...texts(),
    publishedAt: instant().notNull(),
    /** Whether it was published as the terms of service or as the page about privacy, so that everyone can always read it. */
    isKept: boolean().notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
  },
  (t) => [unique().on(t.pageId, t.number), index().on(t.adminId)],
);

/** That a customer has accepted the terms of service: when they came, or with an order or a quote. */
export const acceptances = snakeCase.table(
  "acceptances",
  {
    id: id<AcceptanceId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    orderId: uuid()
      .$type<OrderId>()
      .references(() => orders.id, { onDelete: "cascade" }),
    quoteId: uuid()
      .$type<QuoteId>()
      .references(() => quotes.id, { onDelete: "cascade" }),
    /** The version that they have read, which therefore stays. */
    pageVersionId: uuid()
      .$type<PageVersionId>()
      .references(() => pageVersions.id),
    /** Or where they were. */
    url: text(),
    language: text().$type<Language>().notNull(),
    /** Who has accepted them for the customer. */
    userId: uuid()
      .$type<UserId>()
      .references(() => users.id, { onDelete: "set null" }),
    acceptedAt: instant().notNull(),
  },
  (t) => [
    index().on(t.customerId),
    unique().on(t.orderId),
    unique().on(t.quoteId),
    index().on(t.pageVersionId),
    index().on(t.userId),
    check("acceptances_of_one", sql`num_nonnulls(${t.pageVersionId}, ${t.url}) = 1`),
    check("acceptances_with_one", sql`num_nonnulls(${t.orderId}, ${t.quoteId}) <= 1`),
  ],
);
