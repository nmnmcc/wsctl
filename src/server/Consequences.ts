/** What an operation would bring with it, which a rehearsal of it shows. */
import { inArray } from "drizzle-orm";
import { Array, Effect, HashMap, HashSet, Number, Option, Order, Ref, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { Consequence, type Consequences } from "#domain/Consequences";
import type { CustomerId, InvoiceId, ServiceId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import type { InvoiceStatus } from "#domain/Vocabulary";

import { Actor } from "./Actor.ts";
import * as Ahead from "./Ahead.ts";
import { Database } from "./database/Database.ts";
import { ticketFees, tickets } from "./database/schema/index.ts";
import * as Jobs from "./Jobs.ts";
import { balanceOf } from "./Ledger.ts";
import { addressesOf } from "./mail/AccountReaders.ts";
import { lockAccounts, rehearsal } from "./Operation.ts";
import { ofCustomer, ofInvoice, ofService, serviceName } from "./Reference.ts";
import { permitted } from "./Staff.ts";

/** Nothing is said of what there is none of. */
export const counting = (_tag: Extract<Consequence, { readonly count: number }>["_tag"], count: number): Consequences =>
  count === 0 ? [] : [{ _tag, count }];

type MailJob = Extract<Job, { readonly _tag: "Mail" }>;

/** The mails that go out, and who gets it if it is one to a customer, for whoever may know that. */
const mailing = Effect.fnUntraced(function* (ordered: ReadonlyArray<MailJob>) {
  const mails = yield* Effect.filter(ordered, ({ message, recipient }) =>
    // Nobody may be left for the mail about an invoice where another one confirms the order.
    recipient._tag === "Customer" && message._tag === "InvoiceCreated" && message.confirmed !== undefined
      ? Effect.map(addressesOf(recipient.id, message), Array.isReadonlyArrayNonEmpty)
      : Effect.succeed(true),
  );
  const only = mails.length === 1 ? mails[0] : undefined;
  if (only?.recipient._tag !== "Customer" || !(yield* permitted)("customers")) return counting("Mails", mails.length);
  const to = yield* addressesOf(only.recipient.id, only.message);
  return Array.isReadonlyArrayNonEmpty(to) ? [{ _tag: "Mails" as const, count: 1, to }] : [];
});

const dayIn = (days: Ahead.Days, id: ServiceId) => Option.getOrNull(HashMap.get(days, id));

/** The services that are suspended on another day than before. */
const suspensions = Effect.fnUntraced(function* (before: Ahead.Days, after: Ahead.Days) {
  const { read } = yield* Database;
  const moved = Array.filter(
    Array.dedupe([...HashMap.keys(before), ...HashMap.keys(after)]),
    (id) => dayIn(before, id) !== dayIn(after, id),
  );
  if (Array.isReadonlyArrayEmpty(moved)) return [];
  const services = yield* read.query.services.findMany({
    ...ofService,
    where: { id: { in: moved } },
    orderBy: { id: "asc" },
  });
  return Array.map(services, (service): Consequence => ({
    _tag: "Suspension",
    service: serviceName(service),
    from: dayIn(before, service.id),
    to: dayIn(after, service.id),
  }));
});

/** The invoices of some customers that are in one of some states, with what is left to pay of them. */
const billedTo = Effect.fnUntraced(function* (
  customers: ReadonlyArray<CustomerId>,
  states: ReadonlyArray<InvoiceStatus>,
) {
  const { read } = yield* Database;
  const found = yield* read.query.invoices.findMany({
    ...ofInvoice,
    columns: { ...ofInvoice.columns, credit: true, paid: true, payable: true },
    where: { customerId: { in: [...customers] }, status: { in: [...states] } },
    with: { customer: ofCustomer },
    orderBy: { id: "asc" },
  });
  return Array.map(found, ({ credit, customer: { money: currency, ...customer }, paid, payable, ...invoice }) => ({
    invoice,
    customer,
    currency,
    credit,
    payable,
    balance: balanceOf({ credit, paid, payable }),
  }));
});
type Owed = Effect.Success<ReturnType<typeof billedTo>>;

/** The invoices that were withdrawn or reduced since, or have got money or lost some. */
const reliefs = Effect.fnUntraced(function* (before: Owed) {
  const { read } = yield* Database;
  const now = yield* read.query.invoices.findMany({
    where: { id: { in: Array.map(before, ({ invoice }) => invoice.id) } },
    columns: { id: true, status: true, credit: true, paid: true, payable: true },
  });
  return Array.flatMap(before, ({ balance, currency, invoice, payable }): Consequences => {
    const after = Array.findFirst(now, ({ id }) => id === invoice.id);
    if (Option.isNone(after)) return [];
    const isWhole = after.value.status === "cancelled";
    const by = isWhole ? balance : Amount.subtract(payable, after.value.payable);
    const left = isWhole || after.value.status === "paid" ? Amount.zero : balanceOf(after.value);
    return [
      ...(by > 0 ? [{ _tag: "Relief", invoice, by: { amount: by, currency }, isWhole } as const] : []),
      ...(by === 0 && left !== balance
        ? [{ _tag: "Settled", invoice, from: { amount: balance, currency }, to: { amount: left, currency } } as const]
        : []),
    ];
  });
});

/** What some customers have paid of their invoices, so that it is known afterwards which of them they owe again. */
const paidBy = Effect.fnUntraced(function* (customers: ReadonlyArray<CustomerId>) {
  const { read } = yield* Database;
  const found = yield* read.query.invoices.findMany({
    where: { customerId: { in: [...customers] }, status: "paid" },
    columns: { id: true },
  });
  return HashSet.fromIterable(Array.map(found, Struct.get("id")));
});

/** The invoices that were not there before, also those that the credit has paid at once, or that were paid. */
const bills = Effect.fnUntraced(function* (
  customers: ReadonlyArray<CustomerId>,
  before: Owed,
  paid: HashSet.HashSet<InvoiceId>,
) {
  const others = Array.filter(
    yield* billedTo(customers, ["unpaid", "paid"]),
    ({ invoice: { id } }) => !Array.some(before, ({ invoice }) => invoice.id === id),
  );
  return Array.flatMap(others, ({ balance, credit, currency, customer, invoice, payable }): Consequences => {
    if (!HashSet.has(paid, invoice.id)) {
      return [{ _tag: "Bill", customer, of: { amount: payable, currency }, credit: { amount: credit, currency } }];
    }
    return invoice.status === "unpaid" ? [{ _tag: "Owed", invoice, of: { amount: balance, currency } }] : [];
  });
});

/** How much paid work is proposed in the tickets of some customers, whatever they have said of it. */
const proposedTo = Effect.fnUntraced(function* (customers: ReadonlyArray<CustomerId>) {
  const { read } = yield* Database;
  return yield* read.$count(
    ticketFees,
    inArray(
      ticketFees.ticketId,
      read
        .select({ id: tickets.id })
        .from(tickets)
        .where(inArray(tickets.customerId, [...customers])),
    ),
  );
});

const isOfInvoices = Consequence.isAnyOf(["Relief", "Settled", "Bill", "Owed", "Uncharged", "CreditNote"]);

/** Staff who may not see what customers owe learn how much happens to invoices, and nothing about any of them. */
const toldTo = Effect.fnUntraced(function* (found: Consequences) {
  const actor = yield* Actor;
  if (actor._tag !== "Admin" || (yield* permitted)("billing")) return found;
  return [
    ...Array.filter(found, (each) => !isOfInvoices(each)),
    ...counting("Invoices", Array.length(Array.filter(found, isOfInvoices))),
  ];
});

/** Something that is only there while it is done, such as a document, and what would come of it. */
export interface Witnessed<A> {
  readonly seen: A;
  readonly consequences: Consequences;
}

/**
 * What would come of something that is done to the accounts of some customers, with what the work itself says of that, and
 * with what it has seen meanwhile.
 */
export const witnessed = Effect.fn("Consequences.witnessed")(function* <A, E, R>(
  customers: ReadonlyArray<CustomerId>,
  work: Effect.Effect<Witnessed<A>, E, R>,
) {
  const ordered = yield* Ref.make<ReadonlyArray<Job>>([]);
  const jobs = yield* Jobs.make({
    ...(yield* Jobs.Jobs),
    offer: (job) => Ref.update(ordered, Array.append(job)),
  });
  return yield* rehearsal(
    Effect.gen(function* () {
      // What a lost race has ordered is not ordered again.
      yield* Ref.set(ordered, []);
      yield* lockAccounts(customers);
      const before = yield* Ahead.suspensionsOf(customers);
      const owed = yield* billedTo(customers, ["unpaid"]);
      const paid = yield* paidBy(customers);
      const proposed = yield* proposedTo(customers);
      const { consequences: said, seen } = yield* work;
      const moved = yield* suspensions(before, yield* Ahead.suspensionsOf(customers));
      const money = [...(yield* reliefs(owed)), ...(yield* bills(customers, owed, paid))];
      const withdrawn = proposed - (yield* proposedTo(customers));
      const mails = yield* mailing(Array.filter(yield* Ref.get(ordered), (job) => job._tag === "Mail"));
      const all = [...said, ...money, ...counting("Proposals", withdrawn), ...mails, ...moved];
      return { seen, consequences: yield* toldTo(all) };
    }),
  ).pipe(Effect.provideService(Jobs.Jobs, jobs));
});

/** The same of work that has nothing to show but what it says. */
export const foretold = <E, R>(customers: ReadonlyArray<CustomerId>, work: Effect.Effect<Consequences, E, R>) =>
  Effect.map(
    witnessed(
      customers,
      Effect.map(work, (consequences) => ({ seen: null, consequences })),
    ),
    Struct.get("consequences"),
  );

/** What would come of something that is done to the accounts of some customers. */
export const foreseen = <A, E, R>(customers: ReadonlyArray<CustomerId>, work: Effect.Effect<A, E, R>) =>
  foretold(customers, Effect.as(work, []));

/** What is suspended first comes first. */
const byDay = Order.mapInput(
  Order.String,
  ({ from, to }: Extract<Consequence, { readonly _tag: "Suspension" }>) => from ?? to ?? "",
);

const sumOf = (some: ReadonlyArray<{ readonly count: number }>) => Number.sumAll(Array.map(some, Struct.get("count")));

/** What several operations bring with them, each of which is on an account of its own. */
export const together = (found: ReadonlyArray<Consequences>): Consequences => {
  const all = Array.flatten(found);
  const suspended = Array.filter(all, Consequence.guards.Suspension);
  const mails = Array.filter(all, Consequence.guards.Mails);
  const proposals = Array.filter(all, Consequence.guards.Proposals);
  const invoices = Array.filter(all, Consequence.guards.Invoices);
  const others = Array.filter(
    all,
    Consequence.isAnyOf(["Customer", "Renewal", "Billing", "Relief", "Settled", "Bill", "Owed"]),
  );
  return [
    ...others,
    ...counting("Invoices", sumOf(invoices)),
    ...counting("Proposals", sumOf(proposals)),
    ...(mails.length === 1 ? mails : counting("Mails", sumOf(mails))),
    ...Array.sort(suspended, byDay),
  ];
};
