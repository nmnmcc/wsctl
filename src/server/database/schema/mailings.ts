/** Mails to many customers: campaigns, and those that go out by themselves. */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  primaryKey,
  snakeCase,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { CampaignStatus } from "#domain/Campaigns";
import { CustomerConditions } from "#domain/Conditions";
import { FollowUpConditions, PassedOver } from "#domain/FollowUps";
import type {
  AdminId,
  CampaignFileId,
  CampaignId,
  ConditionSetId,
  CustomerId,
  FollowUpId,
  MailId,
  PromotionId,
} from "#domain/Ids";
import type { Language } from "#domain/Language";
import { Subscriber } from "#domain/MailingLists";
import { MailingKind, Sender, TranslatedDraft, usualSender } from "#domain/Message";
import type { ModuleName } from "#domain/Modules";
import { Scan } from "#domain/StoredFile";
import type { Email } from "#domain/Text";
import { Halt } from "#domain/Trouble";

import { day, id, instant, json } from "../columns.ts";
import { promotions } from "./catalog.ts";
import { customers } from "./customers.ts";
import { admins, isClosed, storeOf } from "./system.ts";

export const campaignStatus = pgEnum("campaign_status", CampaignStatus.literals);
export const mailingKind = pgEnum("mailing_kind", MailingKind.literals);
export const passedOver = pgEnum("passed_over", PassedOver.literals);

/** The ID of a mail is there before the mail is, so that what came of it is found in the log. */
const mailId = () =>
  uuid()
    .$type<MailId>()
    .notNull()
    .default(sql`uuidv7()`);

export const campaigns = snakeCase.table(
  "campaigns",
  {
    id: id<CampaignId>(),
    name: text().notNull(),
    sender: json(Sender).notNull().default(usualSender),
    conditions: json(CustomerConditions).notNull(),
    draft: json(TranslatedDraft).notNull(),
    /** What readers get for whom there is no text in their language. */
    substitute: text().$type<Language>(),
    kind: mailingKind().notNull(),
    portion: integer().notNull(),
    minutes: integer().notNull(),
    failureLimit: integer(),
    /** The promotion that it tells of. By its code it is known what the mails have brought. */
    promotionId: uuid()
      .$type<PromotionId>()
      .references(() => promotions.id, { onDelete: "set null" }),
    /** Who has written it. */
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    status: campaignStatus().notNull().default("draft"),
    startsAt: instant(),
    /** How many customers it was for when it began. */
    recipients: integer().notNull().default(0),
    /** When the next portion goes out. */
    nextAt: instant(),
    /** Since when it goes out without a rest. How many mails fail is counted from then on. */
    goesOnSince: instant(),
    endedAt: instant(),
    halt: json(Halt),
  },
  (t) => [
    index("campaigns_open")
      .on(t.id)
      .where(sql`${t.status} in ('scheduled', 'sending')`),
    check(
      "campaigns_times",
      sql`(${t.startsAt} is null) = (${t.status} in ('template', 'draft')) and (${t.nextAt} is null) = (${t.status} <> 'sending')
        and (${t.goesOnSince} is null) = (${t.status} <> 'sending')
        and (${t.endedAt} is null) = (${t.status} not in ('sent', 'cancelled'))`,
    ),
    check("campaigns_halt", sql`${t.halt} is null or ${t.status} in ('draft', 'paused')`),
  ],
);

/** A file that goes along with every mail of a campaign. A copy of the campaign refers to the same one in its store. */
export const campaignFiles = snakeCase.table(
  "campaign_files",
  {
    id: id<CampaignFileId>(),
    campaignId: uuid()
      .$type<CampaignId>()
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    name: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    /** A random name, by which its store knows it. */
    storedAs: text().notNull(),
    storeId: storeOf(),
    /** What the scanner says of it. */
    scan: json(Scan).notNull(),
  },
  (t) => [
    unique().on(t.campaignId, t.storedAs),
    index().on(t.storedAs),
    index().on(t.storeId),
    index("campaign_files_closed").on(t.storedAs).where(isClosed(t.scan)),
  ],
);

/** Conditions that are kept under a name. Each mailing has its own, so that it stays as it was sent. */
export const conditionSets = snakeCase.table("condition_sets", {
  id: id<ConditionSetId>(),
  name: text().notNull().unique(),
  conditions: json(CustomerConditions).notNull(),
});

/** Those whom staff have left out, although the conditions mean them. */
export const campaignExclusions = snakeCase.table(
  "campaign_exclusions",
  {
    campaignId: uuid()
      .$type<CampaignId>()
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.customerId] }), index().on(t.customerId)],
);

/** Those whom a campaign was for when it began. */
export const campaignRecipients = snakeCase.table(
  "campaign_recipients",
  {
    campaignId: uuid()
      .$type<CampaignId>()
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    mailId: mailId(),
    orderedAt: instant(),
    /** Which mails went out together, counted from one. */
    portion: integer(),
    /** Whether they were not to get it any more when their turn had come. */
    skipped: boolean().notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.customerId] }),
    unique().on(t.mailId),
    check("campaign_recipients_portion", sql`(${t.portion} is null) = (${t.orderedAt} is null)`),
    index("campaign_recipients_waiting")
      .on(t.campaignId, t.customerId)
      .where(sql`${t.orderedAt} is null and not ${t.skipped}`),
  ],
);

export const followUps = snakeCase.table("follow_ups", {
  id: id<FollowUpId>(),
  name: text().notNull(),
  enabled: boolean().notNull(),
  sender: json(Sender).notNull().default(usualSender),
  conditions: json(FollowUpConditions).notNull(),
  draft: json(TranslatedDraft).notNull(),
  /** What readers get for whom there is no text in their language. */
  substitute: text().$type<Language>(),
  kind: mailingKind().notNull(),
  /** Who has written it. */
  adminId: uuid()
    .$type<AdminId>()
    .references(() => admins.id, { onDelete: "set null" }),
  /** The day since which it is on. What would have been sent before is not made up for. */
  since: day().notNull(),
});

/** What has been sent, so that it is not sent again for the same event, and what is not to be sent for it. */
export const followUpMails = snakeCase.table(
  "follow_up_mails",
  {
    followUpId: uuid()
      .$type<FollowUpId>()
      .notNull()
      .references(() => followUps.id, { onDelete: "cascade" }),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    /** What it was sent for: a customer, an order, a service, or a service on the day of a renewal. */
    event: text().notNull(),
    /** The day on which it was to go out. */
    dueOn: day().notNull(),
    mailId: mailId(),
    /** Nothing was sent to whoever was left out by staff, or had had by then all the news that they wanted. */
    sentAt: instant(),
    passedOver: passedOver(),
  },
  (t) => [
    primaryKey({ columns: [t.followUpId, t.event] }),
    index().on(t.customerId),
    unique().on(t.mailId),
    check("follow_up_mails_sent", sql`(${t.sentAt} is null) = (${t.passedOver} is not null)`),
  ],
);

/** The mailing lists elsewhere that were in use, each with when it is compared with the customers again. */
export const mailingLists = snakeCase.table(
  "mailing_lists",
  {
    service: text().$type<ModuleName>().primaryKey(),
    /** Which list it was, once the program has said so. Of another one nothing is known yet. */
    list: text(),
    /** When it was compared to the end the last time. Up to then it is known who has left there. */
    comparedAt: instant(),
    nextAt: instant().notNull(),
    /** When the program kept it from being compared, and how, if that was so the last time. */
    stoppedAt: instant(),
    trouble: text(),
  },
  (t) => [check("mailing_lists_stopped", sql`(${t.stoppedAt} is null) = (${t.trouble} is null)`)],
);

/**
 * What a program elsewhere knows of an address. It is not about an account, as several can have the same address. What has
 * to be told follows from what the accounts are like now, so whatever changes them, be it a merger, needs to know nothing of it.
 */
export const listSubscribers = snakeCase.table(
  "list_subscribers",
  {
    service: text().$type<ModuleName>().notNull(),
    email: text().$type<Email>().notNull(),
    /** By what the program knows them, unless it has never taken them. */
    reference: text(),
    /** What it was told the last time. */
    told: json(Subscriber),
    isOn: boolean().notNull(),
    /** Since when it is known that they have left there. Whoever was taken off from here has not. */
    leftAt: instant(),
    /** What it did not take. The same is not told again before staff ask for that. */
    refused: json(Subscriber),
    /** What it has said against that, or against taking them off. */
    trouble: text(),
  },
  (t) => [
    primaryKey({ columns: [t.service, t.email] }),
    index().on(t.service, t.reference),
    index().on(t.email),
    index("list_subscribers_person").on(sql`(${t.told} ->> 'id')`),
    check("list_subscribers_left", sql`${t.leftAt} is null or not ${t.isOn}`),
    check(
      "list_subscribers_known",
      sql`(${t.reference} is null) = (${t.told} is null) and (${t.reference} is not null or not ${t.isOn})`,
    ),
    check(
      "list_subscribers_refused",
      sql`${t.trouble} is not null or ${t.refused} is null and ${t.reference} is not null`,
    ),
  ],
);
