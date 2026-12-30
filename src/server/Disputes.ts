/**
 * Payments that their payer questions at the bank or at the payment
 * provider. The provider tells where a dispute stands; staff answer it with
 * evidence, or give it up. When it is lost, the money has gone back, and the
 * payment leaves the books as it does when staff strike it: the invoices that
 * it paid are owed again, and what they were for is due again. If it is won
 * after that, the payment is back.
 */
import { and, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Struct } from "effect";

import * as Amount from "#domain/Amount";
import {
  type DisputeCounts,
  type DisputeCountsFilter,
  type DisputeEntry,
  type DisputeFilter,
  DisputeOrder,
  type DisputeOutcome,
  type DisputeSelection,
  type DisputeState,
  type Evidence,
  type OpenDispute,
} from "#domain/Disputes";
import type { DisputedMovement, DisputeView } from "#domain/DisputeView";
import type { CustomerId, DisputeId, InvoiceId, TransactionId } from "#domain/Ids";
import type { GatewayName } from "#domain/Modules";
import type { Money } from "#domain/Money";
import { oneMore } from "#domain/Page";
import { type CustomerName, InvoiceName } from "#domain/Reference";
import { activityText } from "#localization/ActivityText";

import { Database, Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import { ordered } from "./database/Ordered.ts";
import * as tables from "./database/schema/index.ts";
import { matching, searchable, within } from "./database/Search.ts";
import { mailStaff } from "./Jobs.ts";
import { exclusively } from "./Lease.ts";
import * as Ledger from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import type { Event } from "./modules/Gateway.ts";
import {
  Account,
  accountMoney,
  asked,
  auditAccount,
  first,
  inquiry,
  known,
  Office,
  officeWording,
  operation,
  withAccount,
} from "./Operation.ts";
import { postalOf } from "./Places.ts";
import { ofCustomer, ofDispute, ofInvoice } from "./Reference.ts";

type Disputed = Extract<Event, { readonly _tag: "Disputed" }>;
type Dispute = typeof tables.disputes.$inferSelect;

/**
 * Takes a lost dispute's payment out of the books. If some of it went back
 * already, or the payer took back only a part, staff decide what becomes of
 * the rest.
 */
const takeBack = Effect.fnUntraced(function* (dispute: Dispute, fee: Amount.Amount | undefined) {
  const writer = yield* Writer;
  const payment = yield* Ledger.movementOf(dispute.transactionId);
  if (Ledger.leftOf(payment).total !== dispute.amount) return;
  const struck = yield* Ledger.strike(payment, fee);
  yield* writer.update(tables.disputes).set({ strikeId: struck.id }).where(eq(tables.disputes.id, dispute.id));
});

const withStrike = { strike: { columns: { fee: true, isStruck: true } } } as const;

/** What a dispute that is over means for its payment, which has nothing left once it is struck or paid back. */
const outcomeOf = (state: DisputeState, payment: Parameters<typeof Ledger.leftOf>[0]): DisputeOutcome | null => {
  if (state === "won") return "won";
  if (state !== "lost") return null;
  if (payment.isStruck) return "takenBack";
  return Ledger.leftOf(payment).total === 0 ? "refunded" : "left";
};

/** Whether the payment has left the books because the dispute was lost, and is not back since. */
const isTakenBack = ({ strike }: { readonly strike: { readonly isStruck: boolean } | null }) =>
  strike !== null && !strike.isStruck;

/** Notes what a provider told of a dispute, in the account of the payment, which leaves the books if `canTakeBack`. */
const note = Effect.fnUntraced(function* (
  gateway: GatewayName,
  event: Disputed,
  toldAt: DateTime.Utc,
  transactionId: Dispute["transactionId"],
  canTakeBack: boolean,
) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { disputes } = tables;
  const before = yield* writer.query.disputes.findFirst({
    where: { gateway, reference: event.reference },
    with: withStrike,
  });
  // What was told before the latest that is noted says nothing of how the dispute stands.
  if (before !== undefined && DateTime.isLessThan(toldAt, before.toldAt)) return;
  const wasTakenBack = before !== undefined && isTakenBack(before);
  const payment = yield* Ledger.movementOf(transactionId);
  const inBooks = (money: Money) => Ledger.inCurrencyOf(payment, money);
  const state = { reason: event.reason, cause: event.cause ?? null, state: event.state, dueBy: event.dueBy, toldAt };
  const dispute = yield* known(
    first(
      before === undefined
        ? writer
            .insert(disputes)
            .values({
              ...state,
              customerId: customer.id,
              transactionId,
              gateway,
              reference: event.reference,
              amount: yield* inBooks(event.amount),
            })
            .returning()
        : writer.update(disputes).set(state).where(eq(disputes.id, before.id)).returning(),
    ),
  );
  const { reference } = event;
  const named = { transactionId, reference };
  if (before === undefined) {
    yield* auditAccount({ _tag: "DisputeOpened", ...named, payment: event.payment, amount: event.amount });
  } else if (before.state !== event.state) {
    yield* auditAccount({ _tag: "DisputeChanged", ...named, state: event.state });
  }
  if (event.state === "lost" && event.takesBack && canTakeBack && !wasTakenBack) {
    yield* takeBack(dispute, yield* Ledger.feeIn(event.fee, reference, inBooks));
  }
  if (event.state === "won" && wasTakenBack) yield* Ledger.restore(payment);

  if (before?.state === event.state) return;
  const outcome = outcomeOf(event.state, yield* Ledger.movementOf(transactionId));
  if (outcome !== null) {
    // What the provider pays back, it tells by itself, before or after this.
    const isPaidBack = outcome === "left" && !event.takesBack;
    yield* mailStaff({
      _tag: "StaffDisputeDecided",
      disputeId: dispute.id,
      outcome: isPaidBack ? "refunded" : outcome,
    });
  } else if (before === undefined) {
    yield* mailStaff({ _tag: "StaffDispute", disputeId: dispute.id });
  }
});

/** Notes what a provider told of a dispute at a time. One about a payment that the books do not have is not found. */
export const record = Effect.fn("Disputes.record")(function* (
  gateway: GatewayName,
  event: Disputed,
  toldAt: DateTime.Utc,
) {
  const { read } = yield* Database;
  const payment = yield* inquiry(
    asked(
      read.query.transactions.findFirst({
        where: Ledger.called(gateway, event.payment),
        columns: { id: true, customerId: true },
      }),
    ),
  );
  const noted = (canTakeBack: boolean) =>
    operation(withAccount(payment.customerId)(note(gateway, event, toldAt, payment.id, canTakeBack)));
  yield* noted(true).pipe(
    // The credit that came of the payment is spent. The dispute is noted all the same, and staff decide about the money.
    Effect.catchIf(
      (error) => error._tag === "Refused" && error.rule === "customers_credit_covers",
      () => noted(false),
    ),
  );
});

interface Named extends Dispute {
  readonly customer: typeof CustomerName.Type & { readonly money: Money["currency"] };
  readonly payment: { readonly allocations: ReadonlyArray<{ readonly invoice: typeof InvoiceName.Type }> };
  readonly strike: Pick<Ledger.Transaction, "fee" | "isStruck"> | null;
}

const entryOf = ({ customer: { money: currency, ...customer }, payment, strike, ...dispute }: Named): DisputeEntry => ({
  ...Struct.pick(dispute, ["id", "gateway", "reference", "reason", "cause", "state", "dueBy", "createdAt"]),
  amount: { amount: dispute.amount, currency },
  // What was put back into the books has its fee back too.
  fee: strike === null || strike.isStruck ? null : { amount: strike.fee, currency },
  invoices: Array.map(payment.allocations, ({ invoice }) => Struct.pick(invoice, Struct.keys(InvoiceName.fields))),
  customer,
});

/** When a dispute has its turn in the list. Whatever has no end to wait for is far behind all that have one. */
const turnOf = ({ createdAt, dueBy, state }: typeof tables.disputes) => sql`case
  when ${state} = 'answer' then coalesce(extract(epoch from ${dueBy}), 1e11)
  when ${state} = 'waits' then 3e11 - extract(epoch from ${createdAt})
  else 5e11 - extract(epoch from ${createdAt}) end`;

/** The condition that a selection makes. */
const meant = Effect.fnUntraced(function* (selection: DisputeSelection) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { cause, customerId, from, gateway, invoiceId, search, state, until } = selection;
  const { allocations, customers, disputes, invoices } = tables;
  const { transactionId } = disputes;
  return and(
    customerId === undefined ? undefined : eq(disputes.customerId, customerId),
    narrowed(state, (one) => eq(disputes.state, one)),
    narrowed(cause, (one) => eq(disputes.cause, one)),
    narrowed(gateway, (one) => eq(disputes.gateway, one)),
    from === undefined && until === undefined
      ? undefined
      : within(disputes.createdAt, {
          ...Struct.pick(selection, ["from", "until"]),
          zone: DateTime.zoneToString(settings.timeZone),
        }),
    invoiceId === undefined
      ? undefined
      : inArray(
          transactionId,
          read.select({ id: allocations.transactionId }).from(allocations).where(eq(allocations.invoiceId, invoiceId)),
        ),
    search === undefined || search === ""
      ? undefined
      : or(
          matching(search, searchable.dispute(disputes)),
          inArray(
            disputes.customerId,
            read
              .select({ id: customers.id })
              .from(customers)
              .where(matching(search, searchable.customer(customers))),
          ),
          inArray(
            transactionId,
            read
              .select({ id: allocations.transactionId })
              .from(allocations)
              .innerJoin(invoices, eq(invoices.id, allocations.invoiceId))
              .where(matching(search, searchable.invoice(invoices))),
          ),
        ),
  );
});

/** The latest of them, as many as are wanted. */
export const newest = Effect.fn("Disputes.newest")(function* (selection: DisputeSelection, most: number) {
  const { read } = yield* Database;
  const { disputes } = tables;
  return yield* read
    .select(Struct.pick(disputes, ["id", "reference"]))
    .from(disputes)
    .where(yield* meant(selection))
    .orderBy(desc(disputes.id))
    .limit(most);
});

/** How many there are in each state. */
export const counts = Effect.fn("Disputes.counts")(function* (filter: DisputeCountsFilter) {
  const { read } = yield* Database;
  const { disputes } = tables;
  const found = yield* read
    .select({ state: disputes.state, number: count() })
    .from(disputes)
    .where(yield* meant(filter))
    .groupBy(disputes.state);
  const none: DisputeCounts = { all: 0, answer: 0, waits: 0, won: 0, lost: 0 };
  return Array.reduce(found, none, (counted, { number, state }) => ({
    ...counted,
    all: counted.all + number,
    [state]: number,
  }));
});

export const list = Effect.fn("Disputes.list")(function* (filter: DisputeFilter) {
  const { read } = yield* Database;
  const { disputes } = tables;
  const order = ordered(DisputeOrder, filter, disputes.id, { dueBy: turnOf(disputes) });
  const { entries, next } = order.partOf(
    yield* read
      .select({ id: disputes.id, place: order.place })
      .from(disputes)
      .where(and(yield* meant(filter), order.where))
      .orderBy(...order.orderBy)
      .limit(oneMore(filter)),
  );
  const found = yield* read.query.disputes.findMany({
    where: { id: { in: Array.map(entries, Struct.get("id")) } },
    with: {
      customer: ofCustomer,
      payment: { with: { allocations: { with: { invoice: ofInvoice }, orderBy: { invoiceId: "asc" } } } },
      ...withStrike,
    },
  });
  return {
    entries: Array.flatMap(entries, ({ id }) =>
      Array.map(
        Array.filter(found, (dispute) => dispute.id === id),
        entryOf,
      ),
    ),
    next,
  };
});

/** The disputes of the account that are not over, the one that has to be answered first before the others. */
export const open = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read.query.disputes.findMany({
    ...ofDispute,
    where: { customerId: customer.id, ...ofDispute.where },
  });
  return yield* Effect.forEach(found, (dispute) =>
    Effect.map(accountMoney(dispute.amount), (amount): OpenDispute => ({ ...dispute, amount })),
  );
}).pipe(Effect.withSpan("Disputes.open"));

const empty: Evidence = {
  productDescription: "",
  customerName: "",
  customerEmailAddress: "",
  billingAddress: "",
  serviceDate: "",
  accessActivityLog: "",
  cancellationPolicyDisclosure: "",
  refundPolicyDisclosure: "",
  uncategorizedText: "",
};

const find = (id: DisputeId) =>
  Database.use(({ read }) =>
    asked(
      read.query.disputes.findFirst({
        where: { id },
        with: {
          customer: { ...ofCustomer, columns: { ...ofCustomer.columns, email: true, address: true } },
          ...withStrike,
          payment: {
            with: {
              ...Ledger.withShares,
              allocations: {
                with: {
                  invoice: {
                    ...ofInvoice,
                    with: {
                      items: {
                        columns: { description: true },
                        with: {
                          service: { columns: { registeredOn: true, terminatedOn: true } },
                          domain: { columns: { registeredOn: true, endedOn: true } },
                        },
                        orderBy: { id: "asc" },
                      },
                    },
                  },
                },
                orderBy: { invoiceId: "asc" },
              },
            },
          },
        },
      }),
    ),
  );

/**
 * What the customer did in the account, with the time and the address from
 * which they did it, the latest first and as much as a field of the evidence
 * can hold.
 */
const accessBy = Effect.fnUntraced(function* (customerId: CustomerId) {
  const { read } = yield* Database;
  const wording = yield* officeWording;
  const naming = { modules: yield* Modules.named, translate: wording.translate };
  const found = yield* read.query.activities.findMany({
    where: { customerId, actor: "customer", ip: { ne: "" } },
    columns: { activity: true, createdAt: true, ip: true },
    orderBy: { id: "desc" },
    limit: 100,
  });
  return Array.reduce(found, "", (told, { activity, createdAt, ip }) => {
    const line = `${DateTime.formatIso(createdAt)}, ${ip}, ${activityText({ ...wording, naming }, activity)}\n`;
    return told.length + line.length > 20_000 ? told : told + line;
  });
});

/** What the operator has told a bank of its rules the last time, as they are the same for every customer. */
const rulesTold = Effect.gen(function* () {
  const { read } = yield* Database;
  const last = yield* read.query.disputes.findFirst({
    where: { submittedAt: { isNotNull: true } },
    columns: { evidence: true },
    orderBy: { submittedAt: "desc" },
  });
  return Struct.pick(last?.evidence ?? empty, ["cancellationPolicyDisclosure", "refundPolicyDisclosure"]);
});

/** The payment, what took it back or brought it again, and what its invoices got since. */
const movementsOf = Effect.fnUntraced(function* (id: TransactionId, invoiceIds: ReadonlyArray<InvoiceId>) {
  const { read } = yield* Database;
  const found = yield* read.query.transactions.findMany({
    where: {
      OR: [
        { id },
        { refundOf: id },
        { strikeOf: id },
        { restoreOf: id },
        { id: { gt: id }, allocations: { invoiceId: { in: [...invoiceIds] } } },
      ],
    },
    with: { allocations: { with: { invoice: ofInvoice }, orderBy: { invoiceId: "asc" } } },
    orderBy: { id: "asc" },
  });
  return Array.map(found, ({ allocations, ...transaction }) => {
    const isOfIt = Array.contains(
      [transaction.id, transaction.refundOf, transaction.strikeOf, transaction.restoreOf],
      id,
    );
    const theirs = Array.filter(allocations, ({ invoiceId }) => isOfIt || Array.contains(invoiceIds, invoiceId));
    return {
      // Another payment may have been for more than these invoices.
      ...Ledger.movementFrom(
        transaction,
        isOfIt ? transaction.amount : Amount.sumAll(Array.map(theirs, Struct.get("amount"))),
      ),
      fee: transaction.fee,
      invoices: Array.map(theirs, ({ invoice }) => Struct.pick(invoice, Struct.keys(InvoiceName.fields))),
    } satisfies DisputedMovement;
  });
});

/** A dispute with a first draft of its evidence from the records of the account, until staff write their own. */
export const view = Effect.fn("Disputes.view")(function* (id: DisputeId) {
  const found = yield* find(id);
  const { customer, payment } = found;
  const { address, email, money: currency, name } = customer;
  const invoices = Array.map(payment.allocations, Struct.get("invoice"));
  const items = Array.flatMap(invoices, Struct.get("items"));
  const held = Array.flatMap(items, ({ domain, service }) => [
    ...(service === null ? [] : [{ start: service.registeredOn, end: service.terminatedOn }]),
    ...(domain === null ? [] : [{ start: domain.registeredOn, end: domain.endedOn }]),
  ]);
  const { format } = yield* officeWording;
  const opened = yield* Effect.option(Modules.formerGateway(found.gateway));
  const draft: Evidence = {
    ...empty,
    ...(yield* rulesTold),
    productDescription: Array.join(Array.map(items, Struct.get("description")), "\n"),
    customerName: name,
    customerEmailAddress: email ?? "",
    billingAddress: Array.join(postalOf(address), "\n"),
    serviceDate: Array.join(
      Array.dedupe(
        Array.map(held, ({ end, start }) => (end === null ? format.day(start) : format.period({ start, end }))),
      ),
      "\n",
    ),
    accessActivityLog: yield* accessBy(found.customerId),
  };
  return {
    ...entryOf(found),
    payment: {
      ...Struct.pick(payment, ["id", "reference", "method", "paidOn"]),
      amount: { amount: payment.amount, currency },
    },
    evidence: found.evidence ?? draft,
    isDraft: found.evidence === null,
    submittedAt: found.submittedAt,
    isAnsweredHere: Option.exists(opened, (gateway) => gateway.answer !== undefined),
    link: Option.getOrNull(Option.flatMapNullishOr(opened, (gateway) => gateway.disputesPage?.href)),
    outcome: outcomeOf(found.state, payment),
    movements: yield* movementsOf(payment.id, Array.map(invoices, Struct.get("id"))),
  } satisfies DisputeView;
});

/** A dispute about which staff can still do something at its provider. */
const answerable = Effect.fnUntraced(function* (id: DisputeId) {
  const { read } = yield* Database;
  const dispute = yield* inquiry(asked(read.query.disputes.findFirst({ where: { id } })));
  return dispute.state === "answer" ? dispute : yield* Ledger.refuse("dispute_not_answerable");
});

const about = ({ customerId, transactionId }: typeof tables.disputes.$inferSelect): Modules.Concern => ({
  customerId,
  matters: [{ _tag: "Payment", id: transactionId }],
});

/** Two of the staff do not tell the provider different things at the same time. */
const alone = <A, E, R>(effect: Effect.Effect<A, E, R>, id: DisputeId) => exclusively(`dispute:${id}`)(effect);

/** Books what the provider answers about a dispute that staff acted on. */
const books = Effect.fnUntraced(function* (gateway: GatewayName, events: ReadonlyArray<Event>) {
  const toldAt = yield* DateTime.now;
  yield* Effect.forEach(
    Array.filter(events, (event): event is Disputed => event._tag === "Disputed"),
    (event) => record(gateway, event, toldAt),
    { discard: true },
  );
});

/** Gives the provider evidence for the bank, and sends it if `submit` is set. After that, it changes no more. */
export const answer = Effect.fn("Disputes.answer")(function* (id: DisputeId, evidence: Evidence, submit: boolean) {
  const dispute = yield* answerable(id);
  const { customerId, gateway, reference, submittedAt, transactionId } = dispute;
  const { answer: answering } = yield* operation(Modules.formerGateway(gateway));
  if (answering === undefined || submittedAt !== null) return yield* Ledger.refuse("dispute_not_answerable");
  const events = yield* answering(reference, evidence, submit).pipe(
    Modules.logged(gateway, submit ? "submit evidence" : "save evidence", reference, about(dispute)),
  );
  yield* operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const now = yield* DateTime.now;
        yield* writer
          .update(tables.disputes)
          .set({ evidence, submittedAt: submit ? now : null })
          .where(eq(tables.disputes.id, id));
        yield* auditAccount({ _tag: "DisputeAnswered", transactionId, reference, isSubmitted: submit });
      }),
    ),
  );
  return yield* books(gateway, events);
}, alone);

/** Gives a dispute up: the payer keeps the money, and the payment leaves the books. */
export const accept = Effect.fn("Disputes.accept")(function* (id: DisputeId) {
  const dispute = yield* answerable(id);
  const { customerId, gateway, reference, transactionId } = dispute;
  const { accept: accepting } = yield* operation(Modules.formerGateway(gateway));
  if (accepting === undefined) return yield* Ledger.refuse("dispute_not_answerable");
  const events = yield* accepting(reference).pipe(Modules.logged(gateway, "accept dispute", reference, about(dispute)));
  yield* operation(withAccount(customerId)(auditAccount({ _tag: "DisputeAccepted", transactionId, reference })));
  return yield* books(gateway, events);
}, alone);
