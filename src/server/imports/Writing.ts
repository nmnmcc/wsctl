/**
 * Writes what was judged, in the order in which it needs each other and a few hundred records at a time. What has rules
 * of its own in the database goes the way that everything goes there: an invoice is a draft until it has its lines.
 */
import { and, eq, inArray, max, ne, sql } from "drizzle-orm";
import { Array, Effect, Function, Order, Predicate, Redacted, Result, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { CalendarDate } from "#domain/CalendarDate";
import type { CreditReason } from "#domain/Credit";
import { agree } from "#domain/Discount";
import type { CustomerId } from "#domain/Ids";
import type { OriginKind } from "#domain/Imports";

import * as Affiliates from "../Affiliates.ts";
import { Writer } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import * as GuestKeys from "../GuestKeys.ts";
import * as Jobs from "../Jobs.ts";
import * as Licenses from "../Licenses.ts";
import { first, known } from "../Operation.ts";
import * as Quotes from "../Quotes.ts";
import * as PaymentTokens from "../security/PaymentTokens.ts";
import { Vault } from "../security/Vault.ts";
import * as Support from "../Support.ts";
import * as TicketStatuses from "../TicketStatuses.ts";
import type { Affiliates as Bringing } from "./Affiliates.ts";
import type { Brought } from "./Catalogue.ts";
import { oneOf } from "./Ground.ts";
import type { Domains, Services } from "./Holdings.ts";
import type { Methods } from "./Methods.ts";
import type { Moneys } from "./Money.ts";
import { noonOf, type Passed } from "./Passing.ts";
import type { Contacts, Customers, Users } from "./People.ts";
import type { Quotes as Offers } from "./Quotes.ts";
import type { Conversations } from "./Tickets.ts";

/** What is billed regularly. */
const held = { services: tables.services, domains: tables.domains };

/** Everything that comes with an import. */
export interface Judged {
  readonly users: Users;
  readonly customers: Customers;
  readonly contacts: Contacts;
  readonly methods: Methods;
  readonly affiliates: Bringing;
  readonly services: Services;
  readonly domains: Domains;
  readonly money: Moneys;
  readonly quotes: Offers;
  readonly conversations: Conversations;
}

/** So many records at once stay below the number of parameters that a statement can have. */
const atOnce = 500;

/** Writes a few records at a time, and nothing if there are none. */
const inParts = <A, E, R>(
  rows: ReadonlyArray<A>,
  write: (some: Array.NonEmptyArray<A>) => Effect.Effect<unknown, E, R>,
): Effect.Effect<void, E, R> => Effect.forEach(Array.chunksOf(rows, atOnce), write, { discard: true });

/** Why there is credit that comes. The books of the operator leave it out by that. */
const imported: CreditReason = { _tag: "Imported" };

const valuesOf = <A>({ coming }: Pick<Passed<A>, "coming">): ReadonlyArray<A> =>
  Array.map(coming, ({ value }) => value);

/** The numbers that wsctl gives to customers go on behind those that come along, so that nobody gets one of them. */
const keepAhead = Effect.fnUntraced(function* (numbers: ReadonlyArray<number>) {
  if (!Array.isReadonlyArrayNonEmpty(numbers)) return;
  const writer = yield* Writer;
  yield* writer
    .select({
      last: sql`setval(sequence::regclass, greatest(${Array.max(numbers, Order.Number)}::bigint,
        coalesce(pg_sequence_last_value(sequence::regclass), 0)))`,
    })
    .from(sql`pg_get_serial_sequence('customers', 'number') as numbers (sequence)`);
});

const people = Effect.fnUntraced(function* ({ contacts, customers, users }: Judged) {
  const writer = yield* Writer;
  const { contacts: contactRows, creditEntries, customerNotes, customers: customerRows } = tables;
  const accounts = valuesOf(customers);
  yield* inParts(users, (some) => writer.insert(tables.users).values(some));
  const newcomers = Array.flatMap(accounts, ({ added }) => (added === null ? [] : [added.customer]));
  yield* keepAhead(Array.flatMap(newcomers, ({ number }) => (number === undefined ? [] : [number])));
  yield* inParts(newcomers, (some) => writer.insert(customerRows).values(some));
  yield* inParts(
    Array.flatMap(accounts, ({ notes, owner }) =>
      notes === undefined ? [] : [{ customerId: owner.id, text: notes, sticky: false }],
    ),
    (some) => writer.insert(customerNotes).values(some),
  );
  yield* inParts(
    Array.flatMap(accounts, ({ credit, owner }) =>
      credit === 0 ? [] : [{ customerId: owner.id, amount: credit, reason: imported }],
    ),
    (some) => writer.insert(creditEntries).values(some),
  );
  yield* inParts(
    Array.map(valuesOf(contacts), ({ contact }) => contact),
    (some) => writer.insert(contactRows).values(some),
  );
});

/** What customers can be charged with. What a payment provider has to be asked about first is there once it has answered. */
const methods = Effect.fnUntraced(function* ({ methods: { inTurn, mandates, methods: kept } }: Judged) {
  const writer = yield* Writer;
  const ordered = inTurn([
    ...Array.map(valuesOf(kept), (method) => ({ _tag: "Kept" as const, ...method })),
    ...Array.map(valuesOf(mandates), (mandate) => ({ _tag: "Mandate" as const, ...mandate })),
  ]);
  const given = yield* Effect.forEach(ordered, ({ one, position }) =>
    Effect.gen(function* () {
      if (one._tag === "Kept") {
        const { customerId, gateway, id: payMethodId } = one;
        const names = yield* PaymentTokens.sealNames(one.names);
        yield* Jobs.adopt({ customerId, payMethodId, gateway, names, position });
        return [];
      }
      const { _tag, ...mandate } = one;
      const { customerId, ending: label, gateway, id } = mandate;
      const number = yield* Vault.use((vault) => vault.seal("payment", mandate.number));
      const stored = yield* PaymentTokens.stored(Redacted.make(id));
      return [{ mandate: { ...mandate, number }, method: { customerId, gateway, label, position, ...stored } }];
    }),
  );
  const signed = Array.flatten(given);
  yield* inParts(signed, (some) => writer.insert(tables.mandates).values(Array.map(some, Struct.get("mandate"))));
  yield* inParts(signed, (some) => writer.insert(tables.payMethods).values(Array.map(some, Struct.get("method"))));
});

const holdings = Effect.fnUntraced(function* ({ domains, services }: Judged) {
  const writer = yield* Writer;
  const vault = yield* Vault;
  const sealed = yield* Effect.forEach(valuesOf(services), ({ password, service }) =>
    Effect.map(password === undefined ? Effect.succeed(null) : vault.seal("service", password), (secret) => ({
      ...service,
      password: secret,
    })),
  );
  yield* inParts(sealed, (some) => writer.insert(tables.services).values(some));
  // The programs of the customers have keys of the other system until staff fill those in.
  yield* inParts(sealed, (some) => Licenses.provide(inArray(tables.services.id, Array.map(some, Struct.get("id")))));
  yield* inParts(
    Array.flatMap(valuesOf(services), ({ ending, service: { id: serviceId } }) =>
      ending === null ? [] : [{ serviceId, ...ending, askedBy: "customer" as const }],
    ),
    (some) => writer.insert(tables.cancelRequests).values(some),
  );
  const names = valuesOf(domains);
  yield* inParts(
    Array.map(names, ({ domain }) => domain),
    (some) => writer.insert(tables.domains).values(some),
  );
  yield* inParts(
    Array.flatMap(names, ({ domain, extras }) =>
      Array.map(extras, (extra) => ({
        domainId: domain.id,
        extra,
        status: "active" as const,
        // The price of the domain has it already.
        recurringAmount: agree(Amount.zero),
      })),
    ),
    (some) => writer.insert(tables.domainExtras).values(some),
  );
});

/** A column of values for a statement that changes each row by its own. */
const column = (values: ReadonlyArray<string | null>, type: "date" | "text" | "uuid") =>
  sql`${sql.param([...values])}::${sql.raw(type)}[]`;

/** Invoices with their lines. Each gets its number once its lines are there, and then goes on to where it stood. */
const invoices = Effect.fnUntraced(function* ({ money: { billing, invoices: judged } }: Judged) {
  const writer = yield* Writer;
  const { invoiceItems, invoices: rows } = tables;
  const billed = Array.map(valuesOf(judged), ({ invoice }) => invoice);
  const begin = { status: "draft", number: null, proforma: null, paidOn: null } as const;
  yield* inParts(billed, (some) =>
    writer.insert(rows).values(Array.map(some, (invoice) => ({ ...invoice, ...begin }))),
  );
  yield* inParts(billing.items, (some) => writer.insert(invoiceItems).values(some));
  yield* inParts(billed, (some) => {
    const given = sql`unnest(
      ${column(Array.map(some, Struct.get("id")), "uuid")}, ${column(Array.map(some, Struct.get("number")), "text")},
      ${column(Array.map(some, Struct.get("proforma")), "text")}, ${column(Array.map(some, Struct.get("status")), "text")},
      ${column(Array.map(some, Struct.get("paidOn")), "date")}
    ) as given(id, number, proforma, status, paid_on)`;
    const isGiven = eq(rows.id, sql`given.id`);
    const issued = writer
      .update(rows)
      .set({
        status: sql`case when given.number is null then 'cancelled' else 'unpaid' end::invoice_status`,
        number: sql`given.number`,
        proforma: sql`given.proforma`,
        dueAsIssued: sql`case when given.number is distinct from given.proforma then ${rows.dueOn} end`,
      })
      .from(given)
      .where(isGiven);
    const paid = writer
      .update(rows)
      .set({ status: "paid", paidOn: sql`given.paid_on` })
      .from(given)
      .where(and(isGiven, sql`given.status in ('paid', 'refunded')`));
    const withdrawn = writer
      .update(rows)
      .set({ status: sql`given.status::invoice_status` })
      .from(given)
      .where(and(isGiven, sql`given.status in ('cancelled', 'refunded')`, ne(rows.status, "cancelled")));
    return Effect.all([issued, paid, withdrawn], { discard: true });
  });
  const until = (kind: keyof typeof held) => (days: Array.NonEmptyArray<readonly [string, CalendarDate]>) => {
    const table = held[kind];
    return writer
      .update(table)
      .set({ nextInvoice: sql`given.day` })
      .from(
        sql`unnest(${column(
          Array.map(days, ([id]) => id),
          "uuid",
        )}, ${column(
          Array.map(days, ([, day]) => day),
          "date",
        )}) as given(id, day)`,
      )
      .where(eq(table.id, sql`given.id`));
  };
  yield* inParts(billing.until, until("services"));
  yield* inParts(billing.until, until("domains"));
});

/** Payments before what was paid back of them, and what invoices have got before what they gave back. */
const inTurn = <A extends { readonly amount: Amount.Amount }>(moved: ReadonlyArray<A>): ReadonlyArray<A> => [
  ...Array.filter(moved, ({ amount }) => amount > 0),
  ...Array.filter(moved, ({ amount }) => amount < 0),
];

/** Marks what was paid in the other system after it came as unpaid. */
const settle = Effect.fnUntraced(function* (paid: Moneys["paidNow"]) {
  const writer = yield* Writer;
  const { invoices: rows } = tables;
  yield* writer
    .update(rows)
    .set({ status: "paid", past: "settled", paidOn: sql`given.day` })
    .from(
      sql`unnest(${column(Array.map(paid, Struct.get("id")), "uuid")}, ${column(Array.map(paid, Struct.get("paidOn")), "date")}) as given(id, day)`,
    )
    .where(eq(rows.id, sql`given.id`));
});

/** What the lines of these invoices renew is paid for as long as they say. */
const prolong = Effect.fnUntraced(function* (kind: keyof typeof held, paid: Moneys["paidNow"]) {
  const writer = yield* Writer;
  const { invoiceItems } = tables;
  const table = held[kind];
  const renewed = kind === "services" ? invoiceItems.serviceId : invoiceItems.domainId;
  const lines = writer
    .select({ id: renewed, until: max(invoiceItems.periodEnd).as("until") })
    .from(invoiceItems)
    .where(oneOf(invoiceItems.invoiceId, Array.map(paid, Struct.get("id")), "uuid"))
    .groupBy(renewed)
    .as("lines");
  yield* writer
    .update(table)
    .set({ nextDue: sql`greatest(${table.nextDue}, ${lines.until})` })
    .from(lines)
    .where(eq(table.id, lines.id));
});

const payments = Effect.fnUntraced(function* ({
  money: { invoices: judged, paidNow, payments: moved, shares },
}: Judged) {
  const writer = yield* Writer;
  const { allocations, creditEntries, transactions } = tables;
  yield* inParts(inTurn(valuesOf(moved)), (some) => writer.insert(transactions).values(some));
  yield* inParts(inTurn(shares), (some) => writer.insert(allocations).values(some));
  const settled = Array.filterMap(valuesOf(judged), ({ credit, invoice }) =>
    credit === 0
      ? Result.failVoid
      : Result.succeed({
          amount: credit,
          customerId: invoice.customerId,
          invoice,
          createdAt: noonOf(invoice.paidOn ?? invoice.issuedOn),
        }),
  );
  yield* inParts(settled, (some) =>
    writer
      .insert(creditEntries)
      .values(Array.map(some, (entry) => ({ ...Struct.omit(entry, ["invoice"]), reason: imported }))),
  );
  yield* inParts(settled, (some) =>
    writer.insert(creditEntries).values(
      Array.map(some, ({ amount, invoice, ...entry }) => ({
        ...entry,
        invoiceId: invoice.id,
        amount: Amount.negate(amount),
        reason: imported,
      })),
    ),
  );
  yield* inParts(paidNow, (some) =>
    Effect.all([settle(some), prolong("services", some), prolong("domains", some)], { discard: true }),
  );
});

/** Who brought customers, and what they brought them to. */
const affiliates = Effect.fnUntraced(function* ({ affiliates: those, services }: Judged) {
  const writer = yield* Writer;
  const coming = valuesOf(those);
  const named = yield* Effect.forEach(coming, ({ affiliate, code }) =>
    Effect.map(code === null ? Affiliates.newCode : Effect.succeed(code), (own) => ({ ...affiliate, code: own })),
  );
  yield* inParts(named, (some) => writer.insert(tables.affiliates).values(some));
  yield* inParts(
    Array.flatMap(coming, ({ affiliate: { id: affiliateId }, agreed }) =>
      agreed === null ? [] : [{ ...agreed, affiliateId }],
    ),
    (some) => writer.insert(tables.affiliateTerms).values(some),
  );
  yield* inParts(
    Array.flatMap(valuesOf(services), ({ referral }) => Array.fromNullishOr(referral)),
    (some) => writer.insert(tables.referrals).values(some),
  );
});

const quotes = Effect.fnUntraced(function* ({ quotes: those }: Judged) {
  const writer = yield* Writer;
  const named = yield* Effect.forEach(valuesOf(those), ({ number, quote }) =>
    Effect.map(number === null ? Quotes.newNumber : Effect.succeed(number), (own) => ({ ...quote, number: own })),
  );
  yield* inParts(named, (some) => writer.insert(tables.quotes).values(some));
  yield* inParts(
    Array.flatMap(valuesOf(those), ({ items, quote: { id: quoteId } }) =>
      Array.map(items, (item) => ({ ...item, quoteId })),
    ),
    (some) => writer.insert(tables.quoteItems).values(some),
  );
});

const conversations = Effect.fnUntraced(function* ({ conversations: { attachments, messages, tickets } }: Judged) {
  const writer = yield* Writer;
  const named = yield* Effect.forEach(valuesOf(tickets), ({ number, ticket }) =>
    Effect.gen(function* () {
      return {
        ...ticket,
        number: number ?? (yield* Support.newNumber),
        accessKey: ticket.customerId === null ? yield* GuestKeys.make : null,
      };
    }),
  );
  yield* inParts(named, (some) => writer.insert(tables.tickets).values(some));
  yield* TicketStatuses.settle();
  const replies = Array.map(valuesOf(messages), ({ reply }) => reply);
  yield* inParts(replies, (some) => writer.insert(tables.ticketReplies).values(some));
  yield* inParts(
    Array.map(valuesOf(attachments), ({ attachment }) => attachment),
    (some) => writer.insert(tables.attachments).values(some),
  );
  // The others know already who waits for whom.
  const coming = new Set(Array.map(named, ({ id }) => id));
  const older = Array.filter(Array.dedupe(Array.map(replies, ({ ticketId }) => ticketId)), (id) => !coming.has(id));
  yield* Effect.forEach(older, Support.settle, { discard: true });
});

/** What was filled in for custom fields. An account that was here before keeps what it has. */
const answers = Effect.fnUntraced(function* ({ conversations: { tickets }, customers, services }: Judged) {
  const writer = yield* Writer;
  const vault = yield* Vault;
  const given = [
    ...Array.flatMap(valuesOf(customers), ({ filled, owner: { id: customerId } }) =>
      Array.map(filled, (one) => ({ ...one, whose: { customerId } })),
    ),
    ...Array.flatMap(valuesOf(services), ({ filled, service: { id: serviceId } }) =>
      Array.map(filled, (one) => ({ ...one, whose: { serviceId } })),
    ),
    ...Array.flatMap(valuesOf(tickets), ({ filled, ticket: { id: ticketId } }) =>
      Array.map(filled, (one) => ({ ...one, whose: { ticketId } })),
    ),
  ];
  const rows = yield* Effect.forEach(given, ({ field: { id: fieldId, of }, value, whose }) =>
    Effect.gen(function* () {
      const said =
        Predicate.isString(value) || value === true
          ? { value, secret: null }
          : { value: null, secret: yield* vault.seal("field", value) };
      return { fieldId, of, ...whose, ...said };
    }),
  );
  yield* inParts(rows, (some) => writer.insert(tables.fieldValues).values(some).onConflictDoNothing());
});

const originsOf = <A>(
  kind: OriginKind,
  { coming }: Pick<Passed<A>, "coming">,
  keep: (value: A) => { readonly id: string; readonly customerId?: CustomerId | null | undefined },
) =>
  Array.map(coming, ({ digest, id: foreignId, value }) => {
    const { customerId = null, id: recordId } = keep(value);
    return { kind, foreignId, digest, recordId, customerId };
  });

/** Writes down everything that comes. */
export const write = Effect.fn("Writing.write")(function* (judged: Judged) {
  yield* people(judged);
  yield* methods(judged);
  yield* holdings(judged);
  yield* affiliates(judged);
  yield* invoices(judged);
  yield* payments(judged);
  yield* quotes(judged);
  yield* conversations(judged);
  yield* answers(judged);
});

/** Keeps that there was an import, and which record of the other system each new record was. */
export const remember = Effect.fn("Writing.remember")(function* (
  {
    affiliates: bringing,
    contacts,
    conversations: { attachments, messages, tickets },
    customers,
    domains,
    methods: saved,
    money,
    quotes: offers,
    services,
  }: Judged,
  goods: Brought["origins"],
  done: Pick<typeof tables.imports.$inferInsert, "adminId" | "counts" | "sums"> & { readonly source: string },
) {
  const writer = yield* Writer;
  const { id: importId } = yield* known(first(writer.insert(tables.imports).values(done).returning()));
  const kept = [
    ...goods,
    ...originsOf("customers", customers, ({ owner: { id } }) => ({ id, customerId: id })),
    ...originsOf("contacts", contacts, ({ contact }) => contact),
    ...originsOf("methods", saved.methods, Function.identity),
    ...originsOf("mandates", saved.mandates, Function.identity),
    ...originsOf("affiliates", bringing, ({ affiliate }) => affiliate),
    ...originsOf("services", services, ({ service }) => service),
    ...originsOf("domains", domains, ({ domain }) => domain),
    ...originsOf("invoices", money.invoices, ({ invoice }) => invoice),
    ...originsOf("payments", money.payments, Function.identity),
    ...originsOf("quotes", offers, ({ quote }) => quote),
    ...originsOf("tickets", tickets, ({ ticket }) => ticket),
    ...originsOf("messages", messages, ({ customerId, reply: { id } }) => ({ id, customerId })),
    ...originsOf("attachments", attachments, ({ attachment: { id }, customerId }) => ({ id, customerId })),
  ];
  yield* inParts(kept, (some) =>
    writer.insert(tables.origins).values(Array.map(some, (origin) => ({ ...origin, source: done.source, importId }))),
  );
  return importId;
});
