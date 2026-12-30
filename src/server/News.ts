/**
 * Who gets what staff write to many customers, and what goes out by itself. Of news and offers people get as many as they
 * want: whoever wants one mail in a quarter has had it once one was ordered for them, whatever became of it.
 */
import { and, eq, inArray, ne, not, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { Array, Effect, HashSet, Struct } from "effect";

import { type CalendarDate, startOfQuarter } from "#domain/CalendarDate";
import type { MailingFilter } from "#domain/Campaigns";
import type { CustomerId } from "#domain/Ids";
import { type MailingKind, needsConsent } from "#domain/Message";
import { OpenCustomerStatus } from "#domain/Vocabulary";

import { Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import * as tables from "./database/schema/index.ts";
import { joined, matching } from "./database/Search.ts";
import { Office } from "./Operation.ts";

const { customers } = tables;

/** Whoever may get a mail at all, and with news one now and then. */
export const isReader = (kind: MailingKind) =>
  and(
    inArray(customers.status, OpenCustomerStatus.literals),
    needsConsent(kind) ? ne(customers.marketing, "none") : undefined,
  );

/** Whether somebody has had the one mail with news that they want in a quarter. */
export const hadNews = (today: CalendarDate): SQL =>
  sql`(${eq(customers.marketing, "quarterly")} and coalesce(${customers.newsOn} >= ${startOfQuarter(today)}, false))`;

/** Whoever may get a mail that is ordered today. */
export const mayGet = (kind: MailingKind, today: CalendarDate) =>
  and(isReader(kind), needsConsent(kind) ? not(hadNews(today)) : undefined);

/**
 * Which of some customers get a mail that is being ordered. News or an offer counts for them from then on, so that another
 * one that is ordered at the same time does not go to those who want a single one.
 */
export const admit = Effect.fn("News.admit")(function* (some: ReadonlyArray<CustomerId>, kind: MailingKind) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const asking = writer
    .select({ id: customers.id })
    .from(customers)
    .where(and(inArray(customers.id, [...some]), mayGet(kind, today)))
    .orderBy(customers.id);
  if (!needsConsent(kind)) return HashSet.fromIterable(Array.map(yield* asking, Struct.get("id")));
  const readers = Array.map(yield* asking.for("update"), Struct.get("id"));
  yield* writer.update(customers).set({ newsOn: today }).where(inArray(customers.id, readers));
  return HashSet.fromIterable(readers);
});

/** Which of the mails to many somebody looks for, whether they go out once or by themselves. */
export const isSought = (
  mail: Readonly<Record<"adminId" | "draft" | "kind" | "name", SQLWrapper>>,
  { author, kind, search }: MailingFilter,
): SQL =>
  and(
    matching(search, joined(mail.name, sql`${mail.draft}::text`)),
    narrowed(kind, (one) => eq(mail.kind, one)),
    narrowed(author, (one) => eq(mail.adminId, one)),
  ) ?? sql`true`;
