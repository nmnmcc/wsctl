/** Money that moved: the list of it, and what staff note of it by hand. */
import { and, count, desc, eq, exists, gt, gte, inArray, lte, not, or, type SQL, sql } from "drizzle-orm";
import { Array, Effect, Option, Order, pipe, Predicate, Record, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { CalendarDate } from "#domain/CalendarDate";
import type { Consequences as Found } from "#domain/Consequences";
import { BookedId, type CustomerId, type InvoiceId, type TransactionId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import {
  kindOf,
  type MoneyIn,
  type MoneyOut,
  type MoneyShare,
  type MoneyState,
  type MoneyWay,
  nameOfWay,
  type ReceivedPayment,
  sharedOut,
  type TransactionCorrection,
  type TransactionCountsFilter,
  type TransactionEdit,
  type TransactionEntry,
  type TransactionsWanted,
  type TransactionSums,
  type TransactionSumsFilter,
  type TransactionView,
} from "#domain/Payments";

import * as Ahead from "./Ahead.ts";
import { cameIn } from "./Books.ts";
import * as Consequences from "./Consequences.ts";
import { Database, Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, matching, searchable } from "./database/Search.ts";
import { contentsOf } from "./InvoiceContents.ts";
import { mailCustomer } from "./Jobs.ts";
import { exclusively } from "./Lease.ts";
import * as Ledger from "./Ledger.ts";
import { Account, asked, auditAccount, inquiry, operation, withAccount } from "./Operation.ts";
import { requireProvider } from "./plugins/Registry.ts";
import { bankAccountOf, disputeAmong, invoiceName, ofCustomer, ofDispute, ofInvoice } from "./Reference.ts";
import { changedOf } from "./Since.ts";

const isNew = <A>(made: Option.Option<A>) =>
  Option.match(made, {
    onNone: () => Ledger.refuse("transactions_reference_taken"),
    onSome: Effect.succeed,
  });

/** An invoice that waits for money, with what is left to pay of it. */
const awaiting = Effect.fnUntraced(function* ({ amount, id }: MoneyShare) {
  const invoice = yield* Ledger.invoiceOf(id);
  if (invoice.status !== "unpaid" || Predicate.isNull(invoice.number)) {
    return yield* Ledger.refuse("invoice_not_unpaid");
  }
  return { id, amount, balance: Ledger.balanceOf(invoice) };
});

/** Tells the customer of money that staff have entered. */
const tell = Effect.fnUntraced(function* (_tag: "PaymentRecorded" | "PayoutRecorded", transactionId: TransactionId) {
  const { customer } = yield* Account;
  yield* mailCustomer(customer.id, { _tag, transactionId });
});

/** What staff note, with the way in one word, as the books have it. */
type Worded<A extends { readonly gateway: MoneyWay }> = Omit<A, "gateway"> & { readonly gateway: string };

/** The way as the books have it. Whoever names a provider means one that there is, or the one that they have already. */
export const wayInWords = Effect.fnUntraced(function* (way: MoneyWay, former?: string) {
  const name = nameOfWay(way);
  if (Predicate.isString(way) && name !== former) yield* requireProvider(way);
  return name;
});

/** Books money that has arrived from the customer, for some invoices or none. */
const bookReceived = Effect.fnUntraced(function* ({ asCredit, invoices, notify, ...payment }: Worded<MoneyIn>) {
  const wanted = yield* Effect.forEach(invoices, awaiting);
  const [rest, parts] = sharedOut(payment.amount, wanted);
  if (rest < 0) return yield* Ledger.refuse("shares_exceed_money");
  yield* Ledger.checkReference(payment);
  const shares = Array.zipWith(wanted, parts, ({ id }, amount) => ({ id, amount }));
  const id = yield* isNew(
    yield* Effect.provideService(Ledger.distribute(shares, payment, asCredit), Ledger.TellsOfPaid, false),
  );
  if (notify) yield* tell("PaymentRecorded", id);
  return id;
});

export const receive = Effect.fn("Transactions.receive")(function* ({ gateway, ...money }: MoneyIn) {
  return yield* bookReceived({ ...money, gateway: yield* wayInWords(gateway) });
});

/** Books money that was paid to the customer for no invoice. */
const bookPaidOut = Effect.fnUntraced(function* ({ fromCredit, notify, ...payment }: Worded<MoneyOut>) {
  yield* Ledger.checkReference(payment);
  const id = yield* isNew(yield* Ledger.payOut(payment, fromCredit));
  if (notify) yield* tell("PayoutRecorded", id);
  return id;
});

export const payOut = Effect.fn("Transactions.payOut")(function* ({ gateway, ...money }: MoneyOut) {
  return yield* bookPaidOut({ ...money, gateway: yield* wayInWords(gateway) });
});

/** Books money that has arrived for one invoice. What it does not need becomes credit, as does all of it if it is paid. */
export const pay = Effect.fn("Transactions.pay")(function* (id: InvoiceId, payment: ReceivedPayment) {
  const { number, status } = yield* Ledger.invoiceOf(id);
  // Nobody pays for what they have not seen.
  if (Predicate.isNull(number)) return yield* Ledger.refuse("invoice_not_unpaid");
  return yield* receive({ ...payment, invoices: status === "unpaid" ? [{ id, amount: null }] : [], asCredit: true });
});

const ownerOf = (id: TransactionId) =>
  Database.use(({ read }) =>
    asked(read.query.transactions.findFirst({ where: { id }, columns: { customerId: true } })),
  );

/** Whose money it is, for whoever knows only its ID. */
export const withOwnerOf =
  (id: TransactionId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(ownerOf(id), ({ customerId }) => withAccount(customerId)(effect));

/** The invoices that were paid on a day that was wrong were paid on the right one. */
const paidOnAnother = Effect.fnUntraced(function* ({ allocations, paidOn: wrong }: Ledger.Booked, right: CalendarDate) {
  const writer = yield* Writer;
  const { invoices } = tables;
  const ids = Array.map(allocations, Struct.get("invoiceId"));
  yield* writer
    .update(invoices)
    .set({ paidOn: right })
    .where(and(inArray(invoices.id, ids), eq(invoices.paidOn, wrong)));
});

/** What notes that an accountant has some money in the books of a month. */
const asHanded = (id: TransactionId) => eq(tables.booksHanded.entryId, BookedId.make(id));

/** What has a number keeps it if nobody gives it a name. */
const referenceOf = (found: Ledger.Transaction, { reference }: Pick<TransactionEdit, "reference">) =>
  reference === "" ? found.reference : reference;

/** Whether nothing is said of some money but another note. */
const isSame = (found: Ledger.Transaction, input: Worded<TransactionEdit>) =>
  input.fee === found.fee &&
  input.gateway === found.gateway &&
  input.paidOn === found.paidOn &&
  referenceOf(found, input) === found.reference;

/**
 * Puts right what was written about money that moved. Of what a processor told or an accountant has, only the note is
 * the staff's own.
 */
export const edit = Effect.fn("Transactions.edit")(function* (
  id: TransactionId,
  { gateway, ...noted }: TransactionEdit,
) {
  const writer = yield* Writer;
  const found = yield* Ledger.movementOf(id);
  const input = { ...noted, gateway: yield* wayInWords(gateway, found.gateway) };
  yield* Ledger.checkReference(input);
  const { note, paidOn } = input;
  const reference = referenceOf(found, input);
  const isKept = isSame(found, input);
  if (!isKept && Predicate.isNull(found.adminId)) return yield* Ledger.refuse("payment_by_processor");
  if (!isKept && (yield* writer.$count(tables.booksHanded, asHanded(id))) > 0) {
    return yield* Ledger.refuse("payment_handed_over");
  }
  yield* Ledger.notAhead(paidOn);
  yield* writer
    .update(tables.transactions)
    .set(isKept ? { note } : { ...input, reference })
    .where(eq(tables.transactions.id, id));
  yield* auditAccount({ _tag: "TransactionEdited", transactionId: id, reference });
  return paidOn === found.paidOn ? undefined : yield* paidOnAnother(found, paidOn);
});

/** Whether money went elsewhere than it is said to now, or was more or less. */
const isAnother = Effect.fnUntraced(function* (
  found: Ledger.Booked,
  { amount, asCredit, invoices }: TransactionCorrection,
) {
  const got = Array.map(found.allocations, Struct.get("invoiceId"));
  const shared = Amount.sumAll(Array.map(found.allocations, Struct.get("amount")));
  return (
    amount !== Amount.max(found.amount, Amount.negate(found.amount)) ||
    got.length !== invoices.length ||
    Array.isReadonlyArrayNonEmpty(Array.difference(got, invoices)) ||
    // What went to invoices alone is no credit, whatever is said of what is left.
    (shared !== found.amount && asCredit !== (yield* Ledger.isCredited(found)))
  );
});

/**
 * Puts right what staff have noted of money that moved. If it was another amount or for something else, or an accountant
 * has it already, it is taken out of the books and noted anew, and both stay. Answers the entry that counts from now on.
 */
const putRight = Effect.fnUntraced(function* (id: TransactionId, input: TransactionCorrection) {
  const writer = yield* Writer;
  const { asCredit, amount, gateway, invoices, notify, ...rest } = input;
  const found = yield* Ledger.movementOf(id);
  const noted = { ...rest, gateway: yield* wayInWords(gateway, found.gateway) };
  const isOut = found.amount < 0;
  const isNoted = Predicate.isNotNull(found.adminId);
  const isHanded = isNoted && (yield* writer.$count(tables.booksHanded, asHanded(id))) > 0;
  if (!(yield* isAnother(found, input)) && !(isHanded && !isSame(found, noted))) {
    yield* edit(id, { ...rest, gateway });
    if (notify) yield* tell(isOut ? "PayoutRecorded" : "PaymentRecorded", id);
    return id;
  }
  if (!isNoted) return yield* Ledger.refuse("payment_by_processor");
  if (Array.isReadonlyArrayNonEmpty(found.refunds)) return yield* Ledger.refuse("payment_refunded");
  yield* Ledger.strike(found);
  const anew = { ...noted, amount, reference: referenceOf(found, noted), notify };
  return yield* isOut
    ? bookPaidOut({ ...anew, fromCredit: asCredit })
    : bookReceived({ ...anew, invoices: Array.map(invoices, (invoice) => ({ id: invoice, amount: null })), asCredit });
});

export const correct = Effect.fn("Transactions.correct")(
  (id: TransactionId, input: TransactionCorrection) => operation(withOwnerOf(id)(putRight(id, input))),
  // Nothing of it is paid back meanwhile.
  (effect, id) => exclusively(`payment:${id}`)(effect),
);

/** Whether an invoice is paid, and else on which day it is charged by itself, if it is. */
const standingOf = Effect.fnUntraced(function* (id: InvoiceId) {
  const invoice = yield* Ledger.invoiceOf(id);
  const charge = Array.findFirst(yield* Ahead.stepsOf(id), ({ step }) => step === "charge");
  return { invoice: invoiceName(invoice), isPaid: invoice.status === "paid", charge };
});

/** What it would bring with it that something is done with the money of a customer for some invoices, and what that answers. */
export const witnessed = <A, E, R>(
  customerId: CustomerId,
  invoices: ReadonlyArray<InvoiceId>,
  work: Effect.Effect<A, E, R>,
) =>
  Consequences.witnessed(
    [customerId],
    withAccount(customerId)(
      Effect.gen(function* () {
        const currency = Struct.pick((yield* Account).currency, ["code", "decimals"]);
        const credit = yield* Ledger.creditNow;
        const before = yield* Effect.forEach(invoices, standingOf);
        const seen = yield* work;
        const left = yield* Ledger.creditNow;
        const standings = Array.zip(before, yield* Effect.forEach(invoices, standingOf));
        const nothing = { amount: Amount.zero, currency };
        const consequences: Found = [
          // One that stays paid is not among those that are paid now.
          ...Array.flatMap(standings, ([was, is]): Found =>
            was.isPaid && is.isPaid ? [{ _tag: "Settled", invoice: is.invoice, from: nothing, to: nothing }] : [],
          ),
          ...(credit === left
            ? []
            : [{ _tag: "Credit", from: { amount: credit, currency }, to: { amount: left, currency } } as const]),
          ...Array.flatMap(standings, ([was, is]): Found =>
            Option.isSome(was.charge) && Option.isNone(is.charge)
              ? [{ _tag: "Uncharged", invoice: is.invoice, on: was.charge.value.on }]
              : [],
          ),
        ];
        return { seen, consequences };
      }),
    ),
  );

/** The same of what answers nothing. */
export const foreseen = <A, E, R>(
  customerId: CustomerId,
  invoices: ReadonlyArray<InvoiceId>,
  work: Effect.Effect<A, E, R>,
) => Effect.map(witnessed(customerId, invoices, work), Struct.get("consequences"));

/** What it would bring with it that some money is put right. */
export const foreseeCorrection = Effect.fn("Transactions.foreseeCorrection")(function* (
  id: TransactionId,
  input: TransactionCorrection,
) {
  const { customerId } = yield* inquiry(ownerOf(id));
  return yield* foreseen(customerId, input.invoices, putRight(id, input));
});

/** What it would bring with it that money for an invoice is noted. */
export const foreseePayment = Effect.fn("Transactions.foreseePayment")(function* (
  id: InvoiceId,
  payment: ReceivedPayment,
) {
  const { customerId } = yield* inquiry(
    Database.use(({ read }) => asked(read.query.invoices.findFirst({ where: { id }, columns: { customerId: true } }))),
  );
  return yield* foreseen(customerId, [id], pay(id, payment));
});

const ofInvoices = { allocations: { with: { invoice: ofInvoice }, orderBy: { invoiceId: "asc" } } } as const;

type Columns = Pick<
  typeof tables.transactions,
  "amount" | "customerId" | "gateway" | "id" | "paidOn" | "reference" | "strikeOf"
>;

/** How much of some money went again with what is booked against it. */
const goneWith = (booked: ReadonlyArray<Pick<Ledger.Booked, "amount">>) =>
  Amount.negate(Amount.sumAll(Array.map(booked, Struct.get("amount"))));

/** What makes that money is in a state. */
const states = Effect.map(
  Database,
  ({ read }): { readonly [State in MoneyState]: (of: Columns) => SQL | undefined } => {
    const { creditEntries, disputes } = tables;
    const granted = read
      .select({ id: creditEntries.transactionId })
      .from(creditEntries)
      .where(gt(creditEntries.amount, Amount.zero));
    const disputed = read
      .select({ id: disputes.transactionId })
      .from(disputes)
      .where(inArray(disputes.state, ofDispute.where.state.in));
    return {
      in: cameIn,
      out: (of) => not(cameIn(of)),
      credited: (of) => and(cameIn(of), inArray(of.id, granted)),
      disputed: (of) => inArray(of.id, disputed),
    };
  },
);

/** The condition that a filter makes. */
const meant = Effect.fnUntraced(function* (filter: TransactionSumsFilter) {
  const { read } = yield* Database;
  const { currency, customerId, from, gateway, invoiceId, reference, search, state, until } = filter;
  const { allocations, customers, invoices, transactions } = tables;
  const shares = read.select({ id: allocations.transactionId }).from(allocations);
  const isIn = yield* states;
  return (of: Columns) =>
    and(
      customerId === undefined ? undefined : eq(of.customerId, customerId),
      from === undefined ? undefined : gte(of.paidOn, from),
      until === undefined ? undefined : lte(of.paidOn, until),
      narrowed(gateway, (one) => eq(of.gateway, one)),
      reference === undefined ? undefined : eq(of.reference, reference),
      narrowed(state, (one) => isIn[one](of)),
      narrowed(currency, (one) =>
        inArray(of.customerId, read.select({ id: customers.id }).from(customers).where(eq(customers.currency, one))),
      ),
      invoiceId === undefined
        ? undefined
        : exists(shares.where(and(eq(allocations.transactionId, of.id), eq(allocations.invoiceId, invoiceId)))),
      search === undefined || search === ""
        ? undefined
        : or(
            inArray(
              of.id,
              read
                .select({ id: transactions.id })
                .from(transactions)
                .where(matching(search, searchable.transaction(transactions))),
            ),
            inArray(
              of.customerId,
              read
                .select({ id: customers.id })
                .from(customers)
                .where(matching(search, searchable.customer(customers))),
            ),
            inArray(
              of.id,
              read
                .select({ id: allocations.transactionId })
                .from(allocations)
                .innerJoin(invoices, eq(invoices.id, allocations.invoiceId))
                .where(matching(search, searchable.invoice(invoices))),
            ),
          ),
    );
});

/** The IDs of the payments that match, for a query about something else of them. */
export const thoseThatMatch = Effect.fn("Transactions.thoseThatMatch")(function* (filter: TransactionSumsFilter) {
  const { read } = yield* Database;
  const { transactions } = tables;
  const where = yield* meant(filter);
  return read.select({ id: transactions.id }).from(transactions).where(where(transactions));
});

/** The latest of them, as many as are wanted. */
export const newest = Effect.fn("Transactions.newest")(function* (filter: TransactionSumsFilter, most: number) {
  const { read } = yield* Database;
  const { transactions } = tables;
  return yield* read
    .select(Struct.pick(transactions, ["id", "reference"]))
    .from(transactions)
    .where(inArray(transactions.id, yield* thoseThatMatch(filter)))
    .orderBy(desc(transactions.id))
    .limit(most);
});

/** How many there are in each state. */
export const counts = Effect.fn("Transactions.counts")(function* (filter: TransactionCountsFilter) {
  const { read } = yield* Database;
  const { transactions } = tables;
  const isIn = yield* states;
  const where = yield* meant(filter);
  const counted = (state: MoneyState) => sql`count(*) filter (where ${isIn[state](transactions)})`.mapWith(Number);
  const [found] = yield* read
    .select({
      all: count(),
      in: counted("in"),
      out: counted("out"),
      credited: counted("credited"),
      disputed: counted("disputed"),
    })
    .from(transactions)
    .where(where(transactions));
  return found ?? { all: 0, in: 0, out: 0, credited: 0, disputed: 0 };
});

/** What the money comes to that a filter means, for each currency by itself. */
export const sums = Effect.fn("Transactions.sums")(function* (filter: TransactionSumsFilter) {
  const { read } = yield* Database;
  const { currencies, customers, transactions } = tables;
  const { amount, fee } = transactions;
  const where = yield* meant(filter);
  const found = yield* read
    .select({
      currency: { code: currencies.code, decimals: currencies.decimals },
      received: sql`coalesce(sum(${amount}) filter (where ${cameIn(transactions)}), 0)`.mapWith(amount),
      paidOut: sql`coalesce(-sum(${amount}) filter (where not (${cameIn(transactions)})), 0)`.mapWith(amount),
      fees: sql`sum(${fee})`.mapWith(fee),
    })
    .from(transactions)
    .innerJoin(customers, eq(customers.id, transactions.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(where(transactions))
    .groupBy(currencies.code)
    .orderBy(currencies.code);
  return Array.map(found, ({ currency, fees, paidOut, received }): TransactionSums => ({
    received: { amount: received, currency },
    paidOut: { amount: paidOut, currency },
    fees: { amount: fees, currency },
  }));
});

/** The money that moved, the latest first. */
export const list = Effect.fn("Transactions.list")(function* ({ before, ...filter }: TransactionsWanted) {
  const { read } = yield* Database;
  const where = yield* meant(filter);
  const found = yield* read.query.transactions.findMany({
    where: {
      id: after(before),
      RAW: (transaction) => given(and(where(transaction), changedOf(transaction.id, filter))),
    },
    with: {
      customer: ofCustomer,
      ...Ledger.withShares,
      ...ofInvoices,
      credit: { columns: { amount: true } },
      disputes: ofDispute,
    },
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
  return pageOf(
    Array.map(found, ({ credit, customer, disputes, ...transaction }) => ({
      ...Struct.pick(transaction, ["id", "gateway", "method", "reference", "paidOn", "note", "isStruck"]),
      kind: kindOf(transaction),
      amount: { amount: transaction.amount, currency: customer.money },
      refunded: { amount: goneWith(transaction.refunds), currency: customer.money },
      struck: { amount: goneWith(transaction.strikes), currency: customer.money },
      fee: { amount: transaction.fee, currency: customer.money },
      dispute: disputeAmong(disputes, customer.money),
      invoices: Array.map(transaction.allocations, Struct.get("invoice")),
      credited: { amount: Amount.sumAll(Array.map(credit, Struct.get("amount"))), currency: customer.money },
      customer: Struct.pick(customer, ["id", "name"]),
    })) satisfies ReadonlyArray<TransactionEntry>,
    filter,
  );
});

/** Money in the statements of a bank. */
const atBank = { with: { account: { with: { money: { columns: { code: true, decimals: true } } } } } } as const;

/** Some money that moved, and what became of it. */
export const view = Effect.fn("Transactions.view")(function* (id: TransactionId) {
  const { read } = yield* Database;
  const found = yield* asked(
    read.query.transactions.findFirst({
      where: { id },
      with: {
        customer: { ...ofCustomer, columns: { ...ofCustomer.columns, credit: true } },
        admin: { columns: { name: true } },
        bankEntry: atBank,
        settlement: {
          with: {
            money: { columns: { code: true, decimals: true } },
            payments: { columns: { transactionId: true } },
            bankEntry: atBank,
          },
        },
        credit: { columns: { amount: true } },
        allocations: {
          with: { invoice: { ...ofInvoice, columns: { ...ofInvoice.columns, paid: true, credit: true } } },
          orderBy: { invoiceId: "asc" },
        },
        refunds: Ledger.withShares.refunds,
        refunded: true,
        strikes: { with: { allocations: true, restore: true } },
        struck: true,
        restore: true,
        restored: { with: { struck: true } },
        takenIn: true,
        disputes: ofDispute,
      },
    }),
  );
  const { admin, allocations, amount, bankEntry, credit, customer: payer, fee, refunds, restored, strikes } = found;
  const contents = yield* contentsOf(Array.map(allocations, Struct.get("invoiceId")));
  const { rate, settlement, takenAmount, takenIn } = found;
  // The money of a payment is at the bank by itself, or with what the provider sent for several.
  const arrived = bankEntry ?? settlement?.bankEntry ?? null;
  const { credit: balance, money: currency, ...customer } = payer;
  const kind = kindOf(found);
  const standing = { ...found, strikes: Array.filter(strikes, (strike) => !strike.isStruck) };
  const left = Ledger.leftOf(standing);
  const credited = Amount.sumAll(Array.map(credit, Struct.get("amount")));
  return {
    ...Struct.pick(found, [
      "id",
      "gateway",
      "method",
      "reference",
      "paidOn",
      "note",
      "isStruck",
      "startedBy",
      "createdAt",
    ]),
    kind,
    amount: { amount, currency },
    refunded: { amount: goneWith(standing.refunds), currency },
    struck: { amount: goneWith(standing.strikes), currency },
    fee: { amount: fee, currency },
    dispute: disputeAmong(found.disputes, currency),
    customer,
    admin: admin?.name ?? null,
    isEditable: found.adminId !== null && (yield* read.$count(tables.booksHanded, asHanded(id))) === 0,
    isCorrectable: found.adminId !== null && left.total === amount,
    credited: { amount: credited, currency },
    refundable: kind === "payment" ? (credited === 0 ? left.rest : Amount.min(left.rest, balance)) : Amount.zero,
    invoices: Array.map(allocations, ({ amount: part, invoice }) => ({
      ...Struct.omit(invoice, ["credit", "paid"]),
      contents: Option.getOrElse(Record.get(contents, invoice.id), Array.empty),
      amount: part,
      refundable:
        kind === "payment"
          ? pipe(
              left.parts,
              Array.filter(({ invoiceId }) => invoiceId === invoice.id),
              Array.map(Struct.get("amount")),
              Amount.sumAll,
              (rest) => Amount.min(rest, Amount.sumAll([invoice.paid, invoice.credit, balance])),
            )
          : Amount.zero,
    })),
    related: pipe(
      [
        found.refunded,
        found.struck,
        found.restore,
        ...(restored === null ? [] : [restored, restored.struck]),
        ...refunds,
        ...Array.flatMap(strikes, (strike) => [strike, strike.restore]),
      ],
      Array.filter(Predicate.isNotNull),
      Array.sortBy(Order.mapInput(Order.String, Struct.get("id"))),
      Array.map((other) => Ledger.movementFrom(other, other.amount)),
    ),
    taken:
      takenAmount === null || takenIn === null || rate === null
        ? null
        : { amount: { amount: takenAmount, currency: Struct.pick(takenIn, ["code", "decimals"]) }, rate },
    settlement:
      settlement === null
        ? null
        : {
            ...Struct.pick(settlement, ["gateway", "reference", "day"]),
            amount: { amount: settlement.amount, currency: settlement.money },
            payments: settlement.payments.length,
          },
    arrival:
      arrived === null
        ? null
        : {
            bookedOn: arrived.bookedOn,
            account: bankAccountOf(arrived.account),
            amount: { amount: arrived.amount, currency: arrived.account.money },
          },
  } satisfies TransactionView;
});
