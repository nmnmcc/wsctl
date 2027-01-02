/** What customers read of what happened to something that they have. */
import { and, eq, sql } from "drizzle-orm";
import { Array, Effect, Predicate, Schema } from "effect";

import { type CustomerSession, mayAccess } from "#domain/Access";
import type { Activity } from "#domain/Activity";
import {
  HistoryEntry,
  HistoryKind,
  type HistoryOfOwn,
  MemberDeed,
  type MemberDeeds,
  needsOfHistory,
} from "#domain/History";
import type { ContactId, CustomerId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";

import { contactOf } from "./Contacts.ts";
import { Database } from "./database/Database.ts";
import { domains, services } from "./database/schema/index.ts";
import { after, naming } from "./database/Search.ts";
import { Account } from "./Operation.ts";
import * as Reach from "./Reach.ts";

const isTold = Schema.is(HistoryEntry.fields.activity);

/** Whether somebody in an account is told of something that happened there. */
export const isToldTo =
  (session: CustomerSession) =>
  (activity: Activity): activity is HistoryEntry["activity"] =>
    isTold(activity) && mayAccess(session, needsOfHistory[activity._tag]);

/** Whether something happens to the account itself, and to none of its records. */
const isOfAccount = (kind: HistoryKind) => needsOfHistory[kind] === "profile";

/**
 * The order of a service or a domain, or the order itself, with its invoice: until something is here nothing else happens to
 * it, and how it came belongs to it afterwards as well.
 */
const orderOf = Effect.fnUntraced(function* (customerId: CustomerId, about: string) {
  // An order has more in it than one website.
  if (Predicate.isNotNull(yield* Reach.OnlyWebsite)) return [];
  const { read } = yield* Database;
  const ofThing = (things: typeof domains | typeof services) =>
    read
      .select({ orderId: things.orderId })
      .from(things)
      .where(and(eq(things.customerId, customerId), sql`${things.id}::text = ${about}`));
  const found = yield* read.query.orders.findMany({
    where: {
      customerId,
      RAW: ({ id }) => sql`${id}::text = ${about} or ${id} in (${ofThing(domains)} union all ${ofThing(services)})`,
    },
    columns: { id: true, invoiceId: true },
  });
  return Array.flatMap(found, ({ id, invoiceId }) => [id, ...Array.fromNullishOr(invoiceId)]);
});

/** What happened to a record of the account or to the account itself, the latest first, as far as whoever asks may see it. */
export const of = Effect.fn("History.of")(function* (
  session: CustomerSession,
  { about, before, kind: only, limit }: HistoryOfOwn,
) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const kinds = Array.filter(
    only === undefined ? HistoryKind.literals : [only],
    (kind) => isOfAccount(kind) === (about === undefined) && mayAccess(session, needsOfHistory[kind]),
  );
  // Whoever gets to one website only hears of nothing else.
  if (about !== undefined && !(yield* Reach.holdsEither(customer.id, about)))
    return pageOf<HistoryEntry>([], { limit });
  const records = about === undefined ? [] : [about, ...(yield* orderOf(customer.id, about))];
  const found = yield* read.query.activities.findMany({
    where: {
      id: after(before),
      customerId: customer.id,
      RAW: ({ activity, names }) =>
        sql`${about === undefined ? sql`true` : naming(names, records)} and ${activity} ->> '_tag' = any(${sql.param([...kinds])}::text[])`,
    },
    columns: { id: true, actor: true, program: true, activity: true, createdAt: true },
    with: { user: { columns: { name: true } } },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  return pageOf(
    Array.flatMap(found, ({ activity, actor: kind, program, user, ...entry }): ReadonlyArray<HistoryEntry> =>
      isTold(activity)
        ? [
            {
              ...entry,
              by: { kind, name: user?.name ?? null },
              // What staff call their programs is for staff.
              program: kind === "customer" ? program : null,
              activity,
            },
          ]
        : [],
    ),
    { limit },
  );
});

const isDeed = Schema.is(MemberDeed.fields.activity);

/** What somebody has done who was let in to the account, the latest first, as far as whoever asks may see it. */
export const deedsOf = Effect.fn("History.deedsOf")(function* (
  session: CustomerSession,
  id: ContactId,
  { before, limit }: MemberDeeds,
) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { userId } = yield* contactOf(id);
  if (userId === null) return pageOf<MemberDeed>([], { limit });
  const kinds = [
    "AccountJoined",
    ...Array.filter(HistoryKind.literals, (kind) => mayAccess(session, needsOfHistory[kind])),
  ];
  const found = yield* read.query.activities.findMany({
    where: {
      id: after(before),
      customerId: customer.id,
      actorId: userId,
      RAW: ({ activity }) => sql`${activity} ->> '_tag' = any(${sql.param(kinds)}::text[])`,
    },
    columns: { id: true, program: true, activity: true, createdAt: true },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  return pageOf(
    Array.flatMap(found, ({ activity, ...entry }): ReadonlyArray<MemberDeed> =>
      isDeed(activity) ? [{ ...entry, activity }] : [],
    ),
    { limit },
  );
});
