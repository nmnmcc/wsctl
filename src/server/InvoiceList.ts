/** The invoices of all customers, in the order that staff ask for, and what they come to. */
import {
  and,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNotNull,
  lt,
  lte,
  not,
  or,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { Array, DateTime, Effect, HashMap, Number, Option, Order, Record, Schema, Struct } from "effect";

import { named } from "#domain/AllBut";
import * as Amount from "#domain/Amount";
import { addDays, type CalendarDate, ofInstant } from "#domain/CalendarDate";
import type { AdminId, CustomerId, InvoiceId } from "#domain/Ids";
import {
  InvoiceOrder,
  InvoiceShelf,
  type InvoiceSums,
  type InvoiceSumsFilter,
  type LastMail,
  type StaffInvoiceEntry,
  type InvoicesWanted,
} from "#domain/Invoices";
import type { MessageName } from "#domain/Message";
import { convert } from "#domain/Money";
import { oneMore } from "#domain/Page";

import * as Ahead from "./Ahead.ts";
import { entryOf } from "./Billing.ts";
import { isRefused } from "./Clearances.ts";
import * as Currencies from "./Currencies.ts";
import { Database } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import { ordered } from "./database/Ordered.ts";
import * as tables from "./database/schema/index.ts";
import { comingTo, containing, matching, searchable } from "./database/Search.ts";
import * as Invoices from "./Invoices.ts";
import { Office } from "./Operation.ts";
import { ofPurchase, purchasesBilled } from "./Purchases.ts";
import { ofDispute } from "./Reference.ts";
import { changedOf } from "./Since.ts";
import { self } from "./Staff.ts";
import { worth } from "./Worths.ts";

const { allocations, assignments, clearances, currencies, customers, emailLogs, invoiceItems, invoices, transactions } =
  tables;

const openOf = ({ credit, paid, payable }: Readonly<Record<"credit" | "paid" | "payable", SQLWrapper>>) =>
  sql`(${payable} - ${paid} - ${credit})`;

/** What is still to be paid for an invoice. */
export const open = openOf(invoices);

/** Which invoices are in each part of the list. */
export const shelves = (today: CalendarDate): Readonly<Record<InvoiceShelf, SQL | undefined>> => {
  const isUnpaid = eq(invoices.status, "unpaid");
  return {
    unpaid: isUnpaid,
    overdue: and(isUnpaid, lt(invoices.dueOn, today)),
    held: and(isUnpaid, isNotNull(invoices.hold)),
    draft: eq(invoices.status, "draft"),
  };
};

/** The amounts by which people look for an invoice: what it comes to, and what is still owed for it. */
export const amountsOf = (
  invoice: Readonly<Record<"credit" | "paid" | "payable" | "total", SQLWrapper>>,
): ReadonlyArray<SQLWrapper> => [invoice.total, invoice.payable, openOf(invoice)];

const counted = (condition: SQL | undefined) => sql<number>`(count(*) filter (where ${condition}))::int`;

const isShelf = Schema.is(InvoiceShelf);

/** Those of which a national system for invoices has refused a document. */
const withRefused = sql`exists (
  select from ${clearances} where ${clearances.invoiceId} = ${invoices.id} and ${isRefused}
)`;

/** The invoices of a status, or of a part of the list. */
const being = (status: InvoiceSumsFilter["status"], today: CalendarDate): SQL | undefined =>
  narrowed(status, (one) =>
    isShelf(one) ? shelves(today)[one] : one === "refused" ? withRefused : eq(invoices.status, one),
  );

/** Whether somebody looks after them, and who. */
const givenTo = Effect.fnUntraced(function* (assignee: AdminId | "mine" | "nobody") {
  const { read } = yield* Database;
  const among = (which: SQL) =>
    inArray(invoices.id, read.select({ id: assignments.id }).from(assignments).where(which));
  const isNobodys = not(among(isNotNull(assignments.assigneeId)));
  if (assignee === "nobody") return isNobodys;
  if (assignee !== "mine") return among(eq(assignments.assigneeId, assignee));
  const { id } = yield* self;
  return or(isNobodys, among(eq(assignments.assigneeId, id)));
});

/** The condition that a filter makes, but for the status. */
export const meant = Effect.fnUntraced(function* (filter: InvoiceSumsFilter) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { assignee, currency, customerId, gateway, issuedFrom, issuedUntil, lateBy, search, serviceId } = filter;
  const isGiven = assignee === undefined ? undefined : yield* givenTo(named(assignee));
  const paidWith = (name: string) =>
    exists(
      read
        .select({ one: sql`1` })
        .from(allocations)
        .innerJoin(transactions, eq(transactions.id, allocations.transactionId))
        .where(and(eq(allocations.invoiceId, invoices.id), eq(transactions.gateway, name))),
    );
  // Numbers and names are each looked up in an index of their own.
  const found = (text: string) =>
    or(
      inArray(
        invoices.id,
        read
          .select({ id: invoices.id })
          .from(invoices)
          .where(matching(text, searchable.invoice(invoices))),
      ),
      ilike(invoices.proforma, containing(text)),
      inArray(
        invoices.customerId,
        read
          .select({ id: customers.id })
          .from(customers)
          .where(matching(text, searchable.customer(customers))),
      ),
      comingTo(text, amountsOf(invoices), currencies.decimals),
    );
  return and(
    customerId === undefined ? undefined : eq(invoices.customerId, customerId),
    serviceId === undefined
      ? undefined
      : inArray(
          invoices.id,
          read.select({ id: invoiceItems.invoiceId }).from(invoiceItems).where(Invoices.linesFor(read, serviceId)),
        ),
    issuedFrom === undefined ? undefined : gte(invoices.issuedOn, issuedFrom),
    issuedUntil === undefined ? undefined : lte(invoices.issuedOn, issuedUntil),
    narrowed(lateBy, (one) => lte(invoices.dueOn, addDays(today, -one))),
    narrowed(gateway, (one) => or(eq(invoices.gateway, one), paidWith(one))),
    narrowed(currency, (one) => eq(customers.currency, one)),
    narrowed(assignee, () => isGiven),
    search === undefined || search === "" ? undefined : found(search),
  );
});

/** A day as a number, by which a list can be put in order. */
export const dayNumber = (day: SQLWrapper) => sql`${day} - date '2000-01-01'`;

/** What a line of a list says of invoices, each with its place in the order of the list. */
export const lines = (place: SQL<string>) =>
  Effect.map(Database, ({ read }) =>
    read
      .select({
        ...Struct.pick(invoices, ["id", "number", "status", "hold", "issuedOn", "dueOn", "isFinal"]),
        ...Struct.pick(invoices, ["total", "payable", "paid", "credit"]),
        customerId: customers.id,
        name: customers.name,
        money: { code: currencies.code, decimals: currencies.decimals },
        place,
      })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .innerJoin(currencies, eq(currencies.code, customers.currency)),
  );
type Line = Omit<Effect.Success<Effect.Success<ReturnType<typeof lines>>>[number], "place">;

/** What some invoices are for. */
export const contentsIn = Effect.fnUntraced(function* (ids: ReadonlyArray<InvoiceId>) {
  const { read } = yield* Database;
  const found = yield* read.query.invoices.findMany({
    where: { id: { in: [...ids] } },
    columns: { id: true, customerId: true },
    with: { items: { ...ofPurchase, columns: { ...ofPurchase.columns, standing: true }, where: {} } },
  });
  return HashMap.fromIterable(
    Array.map(found, ({ customerId, id, items }) => [id, purchasesBilled(customerId, items)] as const),
  );
});

/** The mails that say what is to be paid. */
const told = {
  InvoiceCreated: "invoice",
  InvoiceReminder: "reminder",
  PaymentReminder: "reminder",
  InvoiceOverdue: "notice",
} as const satisfies Partial<Record<MessageName, LastMail["what"]>>;

/** The latest of these mails that went out about each invoice. */
const lastMails = Effect.fnUntraced(function* (owners: ReadonlyArray<CustomerId>, ids: ReadonlyArray<InvoiceId>) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const name = sql<string>`name`;
  const found = yield* read
    .selectDistinctOn([name], { id: name, message: emailLogs.message, sentAt: emailLogs.sentAt })
    .from(emailLogs)
    .crossJoin(sql`lateral jsonb_array_elements_text(${emailLogs.names}) as name`)
    .where(
      and(
        inArray(emailLogs.customerId, [...owners]),
        inArray(emailLogs.message, Struct.keys(told)),
        inArray(name, [...ids]),
        sql`${emailLogs.sentAt} is not null`,
      ),
    )
    .orderBy(name, sql`${emailLogs.id} desc`);
  return HashMap.fromIterable(
    Array.flatMap(found, ({ id, message, sentAt }): ReadonlyArray<readonly [string, LastMail]> => {
      const what = Record.get<string, LastMail["what"]>(told, message);
      return sentAt === null || Option.isNone(what)
        ? []
        : [[id, { what: what.value, on: ofInstant(DateTime.setZone(sentAt, settings.timeZone)) }]];
    }),
  );
});

/** The lines as staff read them, with what is ahead of those that are unpaid. */
export const written = Effect.fnUntraced(function* (found: ReadonlyArray<Line>) {
  const { read } = yield* Database;
  const ids = Array.map(found, Struct.get("id"));
  const ahead = yield* Ahead.of(ids);
  const contents = yield* contentsIn(ids);
  const mails = yield* lastMails(Array.dedupe(Array.map(found, Struct.get("customerId"))), ids);
  const disputed = yield* read.query.allocations.findMany({
    columns: { invoiceId: true },
    where: { invoiceId: { in: ids }, transaction: { disputes: ofDispute.where } },
  });
  return Array.map(found, ({ customerId, money, name, ...invoice }): StaffInvoiceEntry => ({
    ...entryOf({ ...invoice, customer: { id: customerId, name, money } }),
    about: HashMap.getUnsafe(contents, invoice.id),
    ...Option.getOrElse(HashMap.get(ahead, invoice.id), () => ({ way: null, next: null })),
    last: Option.getOrNull(HashMap.get(mails, invoice.id)),
    isDisputed: Array.some(disputed, ({ invoiceId }) => invoiceId === invoice.id),
  }));
});

/** The IDs of the invoices that match, for a query about something else of them. */
export const thoseThatMatch = Effect.fn("InvoiceList.thoseThatMatch")(function* (filter: InvoiceSumsFilter) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  return read
    .select({ id: invoices.id })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(and(yield* meant(filter), being(filter.status, today)));
});

/** The same as they are, those of the latest first. */
export const idsOf = Effect.fn("InvoiceList.idsOf")(function* (filter: InvoiceSumsFilter, most: number) {
  const found = yield* thoseThatMatch(filter);
  return yield* found.orderBy(desc(invoices.id)).limit(most);
});

/** The invoices that match, in the order that staff ask for. */
export const list = Effect.fn("InvoiceList.list")(function* (filter: InvoicesWanted) {
  const { today } = yield* Office;
  const order = ordered(InvoiceOrder, filter, invoices.id, {
    number: null,
    issuedOn: dayNumber(invoices.issuedOn),
    dueOn: dayNumber(invoices.dueOn),
    total: worth(sql`${invoices.total}`),
    balance: worth(sql`case when ${invoices.status} = 'unpaid' then ${open} else 0 end`),
  });
  const found = yield* (yield* lines(order.place))
    .where(and(order.where, yield* meant(filter), being(filter.status, today), changedOf(invoices.id, filter)))
    .orderBy(...order.orderBy)
    .limit(oneMore(filter));
  const { entries, next } = order.partOf(found);
  return { entries: yield* written(entries), next };
});

/** The day on which the first service is suspended for one of the overdue invoices that match. */
const suspendedFrom = Effect.fnUntraced(function* (filter: InvoiceSumsFilter) {
  const { read } = yield* Database;
  const stops = yield* Ahead.suspensionsAhead();
  const late = (yield* thoseThatMatch({ ...filter, status: "overdue" })).as("late");
  const theirs = yield* read
    .select({ id: late.id })
    .from(late)
    .where(inArray(late.id, Array.map(stops, Struct.get("id"))));
  const days = Array.flatMap(stops, ({ id, on }) => (Array.some(theirs, (one) => one.id === id) ? [on] : []));
  return Array.isReadonlyArrayNonEmpty(days) ? Array.min(days, Order.String) : null;
});

/** How many invoices are in each part of the list, and what is owed for those that match. */
export const sums = Effect.fn("InvoiceList.sums")(function* (filter: InvoiceSumsFilter) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const shelf = shelves(today);
  const found = yield* read
    .select({
      currency: { code: currencies.code, decimals: currencies.decimals },
      rate: currencies.rate,
      all: sql<number>`count(*)::int`,
      unpaid: counted(shelf.unpaid),
      overdue: counted(shelf.overdue),
      held: counted(shelf.held),
      draft: counted(shelf.draft),
      owed: sql`coalesce(sum(${open}) filter (where ${and(shelf.unpaid, being(filter.status, today))}), 0)`.mapWith(
        invoices.payable,
      ),
      late: sql<number>`(count(distinct ${customers.id}) filter (where ${shelf.overdue}))::int`,
      since: sql`min(${invoices.dueOn}) filter (where ${shelf.overdue})`.mapWith(invoices.dueOn),
    })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(yield* meant(filter))
    .groupBy(currencies.code)
    .orderBy(currencies.code);
  const own = yield* Currencies.standard;
  const owed = Array.filter(found, (each) => each.owed !== 0);
  const since = Array.flatMap(found, (each) => Array.fromNullishOr(each.since));
  const added = (part: InvoiceShelf | "all") => Number.sumAll(Array.map(found, Struct.get(part)));
  return {
    counts: {
      all: added("all"),
      unpaid: added("unpaid"),
      overdue: added("overdue"),
      held: added("held"),
      draft: added("draft"),
    },
    owed: Array.map(owed, ({ currency, owed: sum }) => ({ amount: sum, currency })),
    worth: {
      amount: Amount.sumAll(
        Array.map(owed, ({ currency, owed: sum, rate }) => convert(sum, { ...currency, rate }, own)),
      ),
      currency: Struct.pick(own, ["code", "decimals"]),
    },
    rates: Array.flatMap(owed, ({ currency: { code }, rate }) =>
      code === own.code ? [] : [{ code, rate: rate / own.rate }],
    ),
    late: Array.isReadonlyArrayNonEmpty(since)
      ? {
          customers: Number.sumAll(Array.map(found, Struct.get("late"))),
          since: Array.min(since, Order.String),
          suspendsOn: yield* suspendedFrom(filter),
        }
      : null,
  } satisfies InvoiceSums;
});
