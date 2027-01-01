/**
 * Payments that their payer questions at the bank or at the payment
 * provider. The provider tells where a dispute stands; staff answer it with
 * evidence, or give it up. When it is lost, the money has gone back, and what
 * was disputed of the payment leaves the books as it does when staff strike
 * one: the invoices that it paid are owed again, and what they were for is due
 * again. If it is won after that, the money is back.
 */
import { and, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import { Array, ByteSize, DateTime, Effect, Number, Option, Stream, Struct } from "effect";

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
  type EvidenceKind,
  type OpenDispute,
} from "#domain/Disputes";
import type { DisputedMovement, DisputeView } from "#domain/DisputeView";
import { Refused } from "#domain/Errors";
import { isAcceptedType } from "#domain/Files";
import type { CustomerId, DisputeId, InvoiceId, TransactionId } from "#domain/Ids";
import type { GatewayName } from "#domain/Modules";
import type { Money } from "#domain/Money";
import { oneMore } from "#domain/Page";
import { type CustomerName, InvoiceName } from "#domain/Reference";
import { activityText } from "#localization/ActivityText";

import { sending, type StoredFile } from "./Attachments.ts";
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
import * as Scans from "./stores/Scans.ts";

type Disputed = Extract<Event, { readonly _tag: "Disputed" }>;
type Dispute = typeof tables.disputes.$inferSelect;

/**
 * Takes what the payer got back with a lost dispute out of the books. If so
 * much is not left of the payment, as some of it went back before, staff
 * decide what becomes of the rest.
 */
export const takeBack = Effect.fnUntraced(function* (dispute: Dispute) {
  const writer = yield* Writer;
  const payment = yield* Ledger.movementOf(dispute.transactionId);
  if (Ledger.leftOf(payment).total < dispute.amount) return;
  const struck = yield* Ledger.strike(payment, dispute.amount, dispute.fee ?? undefined);
  yield* writer.update(tables.disputes).set({ strikeId: struck.id }).where(eq(tables.disputes.id, dispute.id));
});

const withStrike = { strike: { columns: { id: true, isStruck: true } } } as const;
interface Decided {
  readonly strike: Pick<Ledger.Transaction, "id" | "isStruck"> | null;
}

/** What took the disputed amount out of the books as the dispute was lost, unless it is back since. */
const strikeIn = ({ strike }: Decided) => (strike === null || strike.isStruck ? null : strike.id);

/** What a dispute that is over means for its payment, of which nothing is left once it is struck or paid back. */
const outcomeOf = (
  { state, ...dispute }: Decided & { readonly state: DisputeState },
  payment: Ledger.Booked,
): DisputeOutcome | null => {
  if (state === "won") return "won";
  if (state !== "lost") return null;
  if (payment.isStruck || strikeIn(dispute) !== null) return "takenBack";
  return Ledger.leftOf(payment).total === 0 ? "refunded" : "left";
};

/** Notes what a provider told of a dispute, in the account of the payment. What is lost leaves the books if `canTakeBack`. */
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
  const strikeId = before === undefined ? null : strikeIn(before);
  const payment = yield* Ledger.movementOf(transactionId);
  const inBooks = (money: Money) => Ledger.inCurrencyOf(payment, money);
  const { reference } = event;
  const state = {
    reason: event.reason,
    cause: event.cause ?? null,
    state: event.state,
    dueBy: event.dueBy,
    fee: (yield* Ledger.feeIn(event.fee, reference, inBooks)) ?? null,
    takesBack: event.takesBack,
    toldAt,
  };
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
              reference,
              amount: yield* inBooks(event.amount),
            })
            .returning()
        : writer.update(disputes).set(state).where(eq(disputes.id, before.id)).returning(),
    ),
  );
  const named = { transactionId, reference };
  if (before === undefined) {
    yield* auditAccount({ _tag: "DisputeOpened", ...named, payment: event.payment, amount: event.amount });
  } else if (before.state !== event.state) {
    yield* auditAccount({ _tag: "DisputeChanged", ...named, state: event.state });
  }
  if (event.state === "lost" && event.takesBack && canTakeBack && strikeId === null) yield* takeBack(dispute);
  if (event.state === "won" && strikeId !== null) yield* Ledger.restore(payment, strikeId);

  if (before?.state === event.state) return;
  const decided = yield* known(writer.query.disputes.findFirst({ where: { id: dispute.id }, with: withStrike }));
  const outcome = outcomeOf(decided, yield* Ledger.movementOf(transactionId));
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
}

const entryOf = ({ customer: { money: currency, ...customer }, payment, ...dispute }: Named): DisputeEntry => ({
  ...Struct.pick(dispute, ["id", "gateway", "reference", "reason", "cause", "state", "dueBy", "createdAt"]),
  amount: { amount: dispute.amount, currency },
  fee: dispute.fee === null ? null : { amount: dispute.fee, currency },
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

/** Those that are meant, for a condition of whoever writes them down. */
export const thoseThatMatch = Effect.fn("Disputes.thoseThatMatch")(function* (selection: DisputeSelection) {
  const { read } = yield* Database;
  const { disputes } = tables;
  return read
    .select({ id: disputes.id })
    .from(disputes)
    .where(yield* meant(selection));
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
          files: { columns: { kind: true, name: true, size: true }, orderBy: { kind: "asc" } },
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
        { restored: { strikeOf: id } },
        { id: { gt: id }, allocations: { invoiceId: { in: [...invoiceIds] } } },
      ],
    },
    with: {
      allocations: { with: { invoice: ofInvoice }, orderBy: { invoiceId: "asc" } },
      restored: { columns: { strikeOf: true } },
    },
    orderBy: { id: "asc" },
  });
  return Array.map(found, ({ allocations, restored, ...transaction }) => {
    const isOfIt = Array.contains(
      [transaction.id, transaction.refundOf, transaction.strikeOf, restored?.strikeOf ?? null],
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
    files: found.files,
    accepts: Option.getOrNull(
      Option.map(
        Option.flatMapNullishOr(opened, ({ evidenceFiles }) => evidenceFiles),
        (limits) => ({ ...limits, most: 1 }),
      ),
    ),
    isAnsweredHere: Option.exists(opened, (gateway) => gateway.answer !== undefined),
    link: Option.getOrNull(Option.flatMapNullishOr(opened, (gateway) => gateway.disputesPage?.href)),
    outcome: outcomeOf(found, payment),
    movements: yield* movementsOf(payment.id, Array.map(invoices, Struct.get("id"))),
  } satisfies DisputeView;
});

/** A dispute about which staff can still do something at its provider. */
export const answerable = Effect.fnUntraced(function* (id: DisputeId) {
  const { read } = yield* Database;
  const dispute = yield* inquiry(asked(read.query.disputes.findFirst({ where: { id } })));
  return dispute.state === "answer" ? dispute : yield* Ledger.refuse("dispute_not_answerable");
});

const about = ({ customerId, transactionId }: typeof tables.disputes.$inferSelect): Modules.Concern => ({
  customerId,
  matters: [{ _tag: "Payment", id: transactionId }],
});

/** Two of the staff do not tell the provider different things at the same time. */
export const alone = <A, E, R>(effect: Effect.Effect<A, E, R>, id: DisputeId) => exclusively(`dispute:${id}`)(effect);

/** Books what the provider answers about a dispute that staff acted on. */
const books = Effect.fnUntraced(function* (gateway: GatewayName, events: ReadonlyArray<Event>) {
  const toldAt = yield* DateTime.now;
  yield* Effect.forEach(
    Array.filter(events, (event): event is Disputed => event._tag === "Disputed"),
    (event) => record(gateway, event, toldAt),
    { discard: true },
  );
});

/** The account of a dispute whose evidence can still change, and what its provider takes of files. */
const inPreparation = Effect.fnUntraced(function* (id: DisputeId) {
  const { read } = yield* Database;
  const { customerId, gateway, reference, transactionId } = yield* asked(
    read.query.disputes.findFirst({ where: { id, state: "answer", submittedAt: { isNull: true } } }),
  );
  const { evidenceFiles: accepted } = yield* Modules.formerGateway(gateway);
  if (accepted === undefined) return yield* Ledger.refuse("dispute_not_answerable");
  return {
    customerId,
    accepted,
    about: { _tag: "DisputeAnswered", transactionId, reference, isSubmitted: false } as const,
  };
});

/** Keeps a file with a dispute, in the place of one of the same kind. It goes to the bank together with the evidence. */
export const keepFile = Effect.fn("Disputes.keepFile")(function* (
  id: DisputeId,
  kind: EvidenceKind,
  files: ReadonlyArray<StoredFile>,
) {
  const writer = yield* Writer;
  const { disputeFiles } = tables;
  const { about: said, accepted, customerId } = yield* inPreparation(id);
  const [sent] = files;
  if (sent === undefined) return yield* Ledger.refuse("file_missing");
  const kept = yield* Scans.passing(sent);
  const others = yield* writer.query.disputeFiles.findMany({
    where: { disputeId: id, kind: { ne: kind } },
    columns: { size: true },
  });
  const together = Number.sumAll(Array.map([kept, ...others], Struct.get("size")));
  if (
    !isAcceptedType(kept.name, accepted.types) ||
    ByteSize.isGreaterThan(ByteSize.bytes(together), ByteSize.mebibytes(accepted.megabytes))
  ) {
    return yield* new Refused({ rule: "attachment_refused", detail: kept.name });
  }
  yield* writer.delete(disputeFiles).where(and(eq(disputeFiles.disputeId, id), eq(disputeFiles.kind, kind)));
  yield* writer.insert(disputeFiles).values({ ...kept, disputeId: id, kind });
  return yield* withAccount(customerId)(auditAccount(said));
});

export const removeFile = Effect.fn("Disputes.removeFile")(function* (id: DisputeId, kind: EvidenceKind) {
  const writer = yield* Writer;
  const { disputeFiles } = tables;
  const { about: said, customerId } = yield* inPreparation(id);
  yield* asked(
    first(
      writer
        .delete(disputeFiles)
        .where(and(eq(disputeFiles.disputeId, id), eq(disputeFiles.kind, kind)))
        .returning({ id: disputeFiles.id }),
    ),
  );
  yield* withAccount(customerId)(auditAccount(said));
});

/** A file that is kept with a dispute. None is kept that the scanner has not let pass. */
export const file = Effect.fn("Disputes.file")(function* (disputeId: DisputeId, kind: EvidenceKind) {
  const { read } = yield* Database;
  const found = yield* asked(read.query.disputeFiles.findFirst({ where: { disputeId, kind } }));
  return yield* sending({ ...found, scan: { _tag: "Passed" } });
});

/** The files of a dispute as its provider gets them. */
const filesFor = Effect.fnUntraced(function* (disputeId: DisputeId) {
  const { read } = yield* Database;
  const found = yield* read.query.disputeFiles.findMany({
    where: { disputeId },
    columns: { kind: true },
    orderBy: { kind: "asc" },
  });
  return yield* Effect.forEach(
    found,
    Effect.fnUntraced(function* ({ kind }) {
      const { content, mediaType: type, name } = yield* file(disputeId, kind);
      return { kind, name, type, content: yield* Stream.mkUint8Array(content) };
    }),
  );
});

/** Gives the provider evidence for the bank, and sends it if `submit` is set. After that, it changes no more. */
export const answer = Effect.fn("Disputes.answer")(function* (id: DisputeId, evidence: Evidence, submit: boolean) {
  const dispute = yield* answerable(id);
  const { customerId, gateway, reference, submittedAt, transactionId } = dispute;
  const { answer: answering } = yield* operation(Modules.formerGateway(gateway));
  if (answering === undefined || submittedAt !== null) return yield* Ledger.refuse("dispute_not_answerable");
  const files = submit ? yield* inquiry(filesFor(id)) : [];
  const events = yield* answering(reference, evidence, submit, files).pipe(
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

/** Gives a dispute up: the payer keeps the money, and what they disputed leaves the books. */
export const accept = Effect.fn("Disputes.accept")(function* (id: DisputeId) {
  const dispute = yield* answerable(id);
  const { customerId, gateway, reference, transactionId } = dispute;
  const { accept: accepting } = yield* operation(Modules.formerGateway(gateway));
  if (accepting === undefined) return yield* Ledger.refuse("dispute_not_answerable");
  const events = yield* accepting(reference).pipe(Modules.logged(gateway, "accept dispute", reference, about(dispute)));
  yield* operation(withAccount(customerId)(auditAccount({ _tag: "DisputeAccepted", transactionId, reference })));
  return yield* books(gateway, events);
}, alone);
