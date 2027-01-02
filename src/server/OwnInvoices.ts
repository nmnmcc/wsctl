/** The invoices of an account as its customer goes through them, with how each is paid and what comes next. */
import { and, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Order, pipe, Predicate, Record, Result, String, Struct } from "effect";

import type { CustomerSession } from "#domain/Access";
import * as Amount from "#domain/Amount";
import { calculated, CalculationColumn } from "#domain/Calculation";
import * as CalendarDate from "#domain/CalendarDate";
import { NotFound } from "#domain/Errors";
import { isPaying } from "#domain/Hold";
import type { CustomerId, InvoiceId, JointPaymentId, PayableId } from "#domain/Ids";
import {
  type FromCredit,
  type JointPaymentView,
  type Owed,
  OwnInvoiceColumn,
  type OwnInvoiceEntry,
  type OwnInvoiceFilter,
  type OwnInvoiceSelection,
  type OwnInvoiceSummary,
  type OwnInvoiceView,
  type Scheduled,
  type StaffFailedPayment,
} from "#domain/Invoices";
import { oneMore, pageOf, size } from "#domain/Page";
import type { Receivers } from "#domain/Payments";
import { firstCharge } from "#domain/Pursuit";
import type { Cell } from "#domain/Reports";
import * as TaxId from "#domain/TaxId";
import type { HostName } from "#domain/Text";
import { paidWith as paidWithIn } from "#localization/Cells";
import { purchasesName } from "#localization/Purchases";
import { ratesOf } from "#localization/Sums";

import { Actor } from "./Actor.ts";
import * as Ahead from "./Ahead.ts";
import * as Billing from "./Billing.ts";
import * as Contacts from "./Contacts.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, comingTo, folded, given, matching, naming, searchable } from "./database/Search.ts";
import * as Holds from "./Holds.ts";
import * as InvoiceList from "./InvoiceList.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { addressesOf } from "./mail/AccountReaders.ts";
import * as Modules from "./Modules.ts";
import * as Objections from "./Objections.ts";
import { Account, accountMoney, asked, auditAccount, Office } from "./Operation.ts";
import * as Outlook from "./Outlook.ts";
import * as OwnCharges from "./OwnCharges.ts";
import * as OwnFiles from "./OwnFiles.ts";
import * as Payables from "./Payables.ts";
import * as PaymentLinks from "./PaymentLinks.ts";
import * as Payments from "./Payments.ts";
import { ofPurchase, purchasesBilled, purchasesIn } from "./Purchases.ts";
import type * as ReceiptAddresses from "./ReceiptAddresses.ts";
import { ofOrder } from "./Reference.ts";
import { nextCheck } from "./TaxIds.ts";
import * as TaxIdStates from "./TaxIdStates.ts";

/** What is still for something of the account that is called like this. */
const isAbout = (customerId: CustomerId, site: HostName) => {
  const service = { domain: site, customerId };
  const domain = { name: site, customerId };
  return {
    items: {
      OR: [{ service }, { upgrade: { service } }, { meter: { service } }, { domain }, { domainExtra: { domain } }],
    },
  };
};

/** The payments that an invoice has got, by what they were made with. */
const ofPayments = {
  columns: {},
  where: { amount: { gt: Amount.zero }, transaction: { isStruck: false } },
  with: { transaction: { columns: { gateway: true, method: true } } },
  orderBy: { transactionId: "asc" },
} as const;

/** What the list reads of an invoice beside what every list does. */
const ofOwn = {
  columns: {
    ...Billing.ofEntry.columns,
    owed: true,
    gateway: true,
    payMethodId: true,
    ways: true,
    chargeOn: true,
    chargesTried: true,
  },
  with: {
    ...Billing.ofEntry.with,
    items: { ...ofPurchase, columns: { ...ofPurchase.columns, standing: true }, where: {} },
    allocations: ofPayments,
  },
} as const;

/** The invoices that are meant, the newest first. */
const select = Effect.fnUntraced(function* (
  { before, search = "", site, status, year }: OwnInvoiceFilter,
  limit?: number,
) {
  const { read } = yield* Database;
  const { customer, currency } = yield* Account;
  return yield* read.query.invoices.findMany({
    ...ofOwn,
    where: {
      id: after(before),
      customerId: customer.id,
      status: given(status),
      ...Billing.issued,
      RAW: ({ issuedOn }) => given(year === undefined ? undefined : sql`to_char(${issuedOn}, 'YYYY') = ${year}`),
      ...(site === undefined ? {} : isAbout(customer.id, site)),
      ...(search === ""
        ? {}
        : {
            OR: [
              { RAW: (invoice) => given(matching(search, searchable.invoice(invoice))) },
              {
                RAW: (invoice) =>
                  comingTo(search, InvoiceList.amountsOf(invoice), sql`${currency.decimals}`) ?? sql`false`,
              },
              { items: { RAW: ({ description }) => given(matching(search, folded(description))) } },
            ],
          }),
    },
    orderBy: { id: "desc" },
    ...(limit === undefined ? {} : { limit }),
  });
});

const sameWay = (one: OwnInvoiceEntry["paidBy"][number], other: OwnInvoiceEntry["paidBy"][number]): boolean =>
  one.gateway === other.gateway && one.method === other.method;

/** With what an invoice was paid so far. */
const paidWith = ({
  allocations,
  credit,
}: {
  readonly allocations: ReadonlyArray<{ readonly transaction: OwnInvoiceEntry["paidBy"][number] }>;
  readonly credit: Amount.Amount;
}): Pick<OwnInvoiceEntry, "paidBy" | "usesCredit"> => ({
  paidBy: Array.dedupeWith(Array.map(allocations, Struct.get("transaction")), sameWay),
  usesCredit: credit > 0,
});

/** With what an invoice of the account was paid so far. */
export const paymentsOf = Effect.fn("OwnInvoices.paymentsOf")(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  return paidWith(
    yield* asked(
      read.query.invoices.findFirst({
        where: { id, customerId: customer.id },
        columns: { credit: true },
        with: { allocations: ofPayments },
      }),
    ),
  );
});

/** What a customer is told of an invoice wherever it is listed. */
const entryOf = Effect.fnUntraced(function* (invoice: Effect.Success<ReturnType<typeof select>>[number]) {
  const { customer } = yield* Account;
  const { items, status } = invoice;
  return {
    ...Struct.omit(Billing.entryOf(invoice), ["customer"]),
    about: purchasesBilled(customer.id, items),
    ...paidWith(invoice),
    charge: yield* Payments.chargeOf(invoice),
    awaited: yield* Billing.awaitedOf(invoice.hold),
    suspendsOn: status === "unpaid" ? yield* Ahead.suspensionOf(invoice) : null,
  } satisfies OwnInvoiceEntry;
});

const find = Effect.fnUntraced(function* (filter: OwnInvoiceFilter, limit?: number) {
  return yield* Effect.forEach(yield* select(filter, limit), entryOf);
});

/** The invoices of the account, the newest first. */
export const list = Effect.fn("OwnInvoices.list")(function* (filter: OwnInvoiceFilter) {
  return pageOf(yield* find(filter, oneMore(filter)), filter);
});

/** What was tried to pay an invoice in vain, the latest first, as staff are told of it. */
export const failuresOf = Effect.fnUntraced(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const found = yield* read.query.activities.findMany({
    columns: { id: true, activity: true, createdAt: true },
    where: {
      RAW: ({ activity, names }) =>
        sql`${naming(names, [id])} and ${activity}->>'_tag' in ('ChargeFailed', 'PaymentFailed')`,
    },
    orderBy: { id: "desc" },
    limit: size,
  });
  const explain = yield* OwnCharges.explained;
  return Array.flatMap(found, ({ activity, createdAt: at, id: key }): ReadonlyArray<StaffFailedPayment> => {
    if (activity._tag === "PaymentFailed") {
      const { cause, gateway, reason: said } = activity;
      return [{ id: key, at, gateway, cause, method: "", payMethodId: null, amount: null, said }];
    }
    if (activity._tag !== "ChargeFailed") return [];
    const { amount, gateway, method, reason: said } = activity;
    return [{ id: key, at, gateway, method, amount, said, ...explain(activity, at) }];
  });
});

/** What an authority said of the number for which a buyer owes the taxes themselves. */
const taxIdCheckOf = Effect.fnUntraced(function* ({
  buyer,
  reverseCharge,
}: Pick<Ledger.Invoice, "buyer" | "reverseCharge">) {
  const { customer } = yield* Account;
  const number = TaxId.read(buyer.taxId, buyer.country);
  if (!reverseCharge || Option.isNone(number)) return null;
  const last = yield* TaxIdStates.lastAnswer(customer.id, number.value.text);
  if (last === undefined) return null;
  return { ...Struct.pick(last, ["number", "isValid", "name", "checkedAt"]), nextOn: yield* nextCheck(last) };
});

/** The addresses of the account that get the receipts of some invoices by mail. */
const everyReceiverOf = Effect.fnUntraced(function* (invoices: ReadonlyArray<InvoiceId>) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const template = yield* read.query.mailTemplates.findFirst({
    where: { message: "InvoicePaid" },
    columns: { disabled: true },
  });
  if (template?.disabled === true) return [];
  const each = yield* Effect.forEach(invoices, (invoiceId) =>
    addressesOf(customer.id, { _tag: "InvoicePaid", invoiceId }),
  );
  return Array.dedupe(Array.flatten(each));
});

/** The same for whoever asks. A member who may not see the contacts is only told of themselves. */
const receiversOf = Effect.fnUntraced(function* (invoices: ReadonlyArray<InvoiceId>) {
  const all = yield* everyReceiverOf(invoices);
  const member = yield* Contacts.acting;
  const seesAll = member === null || Array.contains(member.rights?.permissions ?? [], "contacts");
  const to = seesAll ? all : Array.filter(all, (address) => address === member.email);
  return { to, others: all.length - to.length } satisfies Receivers;
});

/** Where whoever pays wants the receipt as well. Nothing if that address of the account gets it anyway. */
export const receiptFor = Effect.fn("OwnInvoices.receiptFor")(function* (
  id: PayableId,
  wanted: ReceiptAddresses.ReceiptAddress,
) {
  const { customer } = yield* Account;
  const invoices = yield* Payables.invoicesOf(id, customer.id);
  const all = yield* everyReceiverOf(Array.map(invoices, Struct.get("id")));
  return Array.contains(all, wanted.email) ? null : wanted;
});

/** What credit went to some invoices, and what of it came back. What tops it up is no payment from it. */
const fromCreditOf = Effect.fnUntraced(function* (ids: ReadonlyArray<InvoiceId>) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const entries = yield* read.query.creditEntries.findMany({
    columns: { id: true, amount: true, reason: true, createdAt: true },
    where: { invoiceId: { in: [...ids] } },
    orderBy: { id: "asc" },
  });
  const used = Array.filter(entries, ({ reason }) => reason._tag !== "FundsAdded");
  // What pays several invoices at once is one payment.
  const together = Array.groupBy(used, ({ createdAt, reason }) => `${DateTime.formatIso(createdAt)} ${reason._tag}`);
  return Array.map(Record.values(together), (parts): FromCredit => ({
    id: parts[0].id,
    day: CalendarDate.ofInstant(DateTime.setZone(parts[0].createdAt, settings.timeZone)),
    amount: Amount.negate(Amount.sumAll(Array.map(parts, Struct.get("amount")))),
  }));
});

/** What else can pay an invoice for which a transfer is announced. */
const insteadOf = Effect.fnUntraced(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const invoice = yield* asked(
    read.query.invoices.findFirst({ where: { id, customerId: customer.id }, with: Ledger.withLines }),
  );
  const { hold, status } = invoice;
  if (status !== "unpaid" || hold?._tag !== "Transfer") return null;
  const balance = yield* accountMoney(Ledger.balanceOf(invoice));
  const { credit, gateways, payMethods } = yield* Billing.waysFor(customer, id, [invoice], balance);
  const others = Array.filter(gateways, ({ gateway }) => gateway !== hold.gateway);
  const isAny =
    credit > 0 || Array.isReadonlyArrayNonEmpty(others) || Array.some(payMethods, ({ isUsable }) => isUsable);
  return isAny ? { credit, gateways: others, payMethods } : null;
});

/** An invoice of the account with everything that its customer is told of it. */
export const view = Effect.fn("OwnInvoices.view")(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { orders, ...invoice } = yield* asked(
    read.query.invoices.findFirst({
      ...ofOwn,
      columns: { ...ofOwn.columns, buyer: true, lastFailed: true, reverseCharge: true },
      where: { id, customerId: customer.id, ...Billing.issued },
      with: { ...ofOwn.with, orders: { ...ofOrder, orderBy: { id: "asc" } } },
    }),
  );
  return {
    ...(yield* Billing.view(id)),
    ...(yield* entryOf(invoice)),
    instead: yield* insteadOf(id),
    orders,
    movable: yield* Ahead.chargeSpan(id),
    objecting: yield* Objections.view(invoice),
    taxIdCheck: yield* taxIdCheckOf(invoice),
    links: yield* PaymentLinks.openFor(id),
    failures: Array.map(yield* failuresOf(id), Struct.omit(["said"])),
    lastFailed: invoice.lastFailed,
    steps: yield* Ahead.stepsOf(id),
    fromCredit: yield* fromCreditOf([id]),
    receipt: yield* receiversOf([id]),
  } satisfies OwnInvoiceView;
});

/**
 * Keeps that somebody of the account has opened an invoice. It is the same visit for a day. Staff who look at the account
 * have not opened it for the customer, and once it is paid nobody asks whether it was read.
 */
export const opened = Effect.fn("OwnInvoices.opened")(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const actor = yield* Actor;
  const invoice = yield* asked(
    read.query.invoices.findFirst({
      columns: { id: true, number: true, status: true },
      where: { id, customerId: customer.id, ...Billing.issued },
    }),
  );
  if (actor._tag !== "User" || invoice.status !== "unpaid") return;
  if (!(yield* Limits.isFirst(["open invoice", id, actor.id], "1 day"))) return;
  yield* auditAccount({ _tag: "InvoiceOpened", ...Ledger.reference(invoice) });
});

/** How the amounts of an invoice come about, as a file for a spreadsheet. */
export const calculation = Effect.fn("OwnInvoices.calculation")(function* (session: CustomerSession, id: InvoiceId) {
  const { lines, number, taxes, total } = yield* Billing.view(id);
  const money = (amount: Amount.Amount): Cell => ({ _tag: "Money", value: { ...total, amount } });
  const nothing: Cell = { _tag: "Nothing" };
  const [rate, ...others] = Array.flatMap(taxes, (tax) => Array.fromNullishOr(tax.rate));
  return yield* OwnFiles.table(
    session,
    number === null ? "invoice" : String.replace(/[^\p{L}\p{N}-]+/gu, "-")(number),
    CalculationColumn.literals,
    (words) =>
      Array.map(
        calculated(lines),
        ({ amount, days, name, period, price, taxable }): Readonly<Record<CalculationColumn, Cell>> => ({
          contents: { _tag: "Text", value: name },
          periodStart: period === null ? nothing : { _tag: "Day", value: period.start },
          // The last day that is paid for, as the invoice has it.
          periodEnd: period === null ? nothing : { _tag: "Day", value: CalendarDate.addDays(period.end, -1) },
          price: money(price),
          days: days === null ? nothing : { _tag: "Count", value: days.days },
          periodDays: days === null ? nothing : { _tag: "Count", value: days.of },
          rate:
            !taxable || rate === undefined
              ? nothing
              : Array.isReadonlyArrayEmpty(others)
                ? { _tag: "Rate", value: rate }
                : { _tag: "Text", value: ratesOf(taxes, words) },
          amount: money(amount),
        }),
      ),
  );
});

/** Several invoices of the account that are paid at once. */
export const jointView = Effect.fn("OwnInvoices.jointView")(function* (id: JointPaymentId) {
  const { customer } = yield* Account;
  const { read } = yield* Database;
  const found = yield* read.query.invoices.findMany({
    ...Billing.ofEntry,
    where: { customerId: customer.id, ...Billing.issued, jointPayments: { id } },
    with: {
      ...Billing.ofEntry.with,
      items: ofPurchase,
      allocations: { orderBy: { transactionId: "asc" }, with: { transaction: { with: Ledger.withShares } } },
    },
    orderBy: { id: "desc" },
  });
  if (Array.isReadonlyArrayEmpty(found)) return yield* new NotFound();
  const open = yield* Payables.openOf(id).pipe(
    Effect.catchTag("Refused", () => Effect.succeed(Array.empty<Ledger.Invoice>())),
  );
  // Where nothing can be paid any more, what is on its way is still not there.
  const owed = Array.isReadonlyArrayEmpty(open)
    ? Amount.sumAll(Array.map(found, Billing.balanceOf))
    : Payables.balanceOf(open);
  const balance = yield* accountMoney(owed);
  const moved = Array.groupBy(
    Array.flatMap(found, ({ allocations }) => allocations),
    ({ transaction }): string => transaction.id,
  );
  return {
    id,
    invoices: Array.map(found, (invoice) => ({
      ...Struct.omit(Billing.entryOf(invoice), ["customer"]),
      about: purchasesIn(customer.id, invoice.items),
    })),
    balance,
    stakes: yield* Ahead.stakesOf(Array.map(open, Struct.get("id"))),
    // One payment has a part for each of them.
    payments: Array.map(Record.values(moved), (parts) =>
      Ledger.movementFrom(parts[0].transaction, Amount.sumAll(Array.map(parts, Struct.get("amount")))),
    ),
    awaited: Option.getOrNull(
      Array.findFirst(yield* Effect.forEach(found, ({ hold }) => Billing.awaitedOf(hold)), Predicate.isNotNull),
    ),
    shares: yield* Billing.sharesOf(open),
    ways: Array.isReadonlyArrayEmpty(open) ? null : yield* Billing.waysFor(customer, id, open, balance),
    lastFailed: yield* Payables.lastFailed(id),
    fromCredit: yield* fromCreditOf(Array.map(found, Struct.get("id"))),
    receipt: yield* receiversOf(Array.map(open, Struct.get("id"))),
  } satisfies JointPaymentView;
});

/** Moves the next charge of an invoice to another day, or back to the one on which it would be by itself. */
export const moveCharge = Effect.fn("OwnInvoices.moveCharge")(function* (id: InvoiceId, on: CalendarDate.CalendarDate) {
  const invoice = yield* Ledger.invoiceOf(id);
  const span = yield* Ahead.chargeSpan(id);
  if (span === null || on < span.from || on > span.until) return yield* Ledger.refuse("charge_not_movable");
  return yield* on === span.from ? Holds.release(id) : Holds.postpone(invoice, on);
});

const byDue = Order.combine(
  Order.mapInput(Order.String, ({ dueOn }: OwnInvoiceEntry) => dueOn),
  Order.mapInput(Order.String, ({ id }: OwnInvoiceEntry) => id),
);

const balanceOf = (invoices: ReadonlyArray<OwnInvoiceEntry>) =>
  accountMoney(Amount.sumAll(Array.map(invoices, ({ balance }) => balance.amount)));

/** What the account owes: each unpaid invoice with how it is paid, and what comes if it is not. */
export const owed = Effect.gen(function* () {
  const invoices = Array.sort(yield* find({ status: "unpaid" }), byDue);
  // Nobody pays again while another payment is under way.
  const [paying, payable] = Array.partition(invoices, (invoice) =>
    isPaying(invoice.hold) ? Result.succeed(invoice) : Result.fail(invoice),
  );
  return {
    balance: yield* balanceOf(payable),
    underWay: yield* balanceOf(paying),
    invoices,
  } satisfies Owed;
}).pipe(Effect.withSpan("OwnInvoices.owed"));

/** The names of the services and domains of the account for which there are invoices. */
const sites = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { domains, invoiceItems, invoices, services } = tables;
  const ofAccount = and(eq(invoices.customerId, customer.id), isNotNull(invoices.number));
  const ofServices = yield* read
    .selectDistinct({ name: services.domain })
    .from(invoiceItems)
    .innerJoin(invoices, eq(invoices.id, invoiceItems.invoiceId))
    .innerJoin(services, eq(services.id, invoiceItems.serviceId))
    .where(and(ofAccount, eq(services.customerId, customer.id)));
  const ofDomains = yield* read
    .selectDistinct({ name: domains.name })
    .from(invoiceItems)
    .innerJoin(invoices, eq(invoices.id, invoiceItems.invoiceId))
    .innerJoin(domains, eq(domains.id, invoiceItems.domainId))
    .where(and(ofAccount, eq(domains.customerId, customer.id)));
  return pipe(
    [...ofServices, ...ofDomains],
    Array.flatMap(({ name }) => (name === null ? [] : [name])),
    Array.dedupe,
    Array.sortBy(Order.String),
  );
});

/** What stands above the list, and by what it can be narrowed down. */
export const summary = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const { invoices, transactions } = tables;
  const year = sql<string>`to_char(${invoices.issuedOn}, 'YYYY')`;
  const [moved] = yield* read
    .select({ amount: sql`coalesce(sum(${transactions.amount}), 0)`.mapWith(transactions.amount) })
    .from(transactions)
    .where(and(eq(transactions.customerId, customer.id), gte(transactions.paidOn, CalendarDate.startOfYear(today))));
  const years = yield* read
    .selectDistinct({ year })
    .from(invoices)
    .where(and(eq(invoices.customerId, customer.id), isNotNull(invoices.number)))
    .orderBy(desc(year));
  return {
    credit: yield* accountMoney(customer.credit),
    ...(yield* Payments.usual),
    paidThisYear: yield* accountMoney(moved?.amount ?? Amount.zero),
    years: Array.map(years, Struct.get("year")),
    sites: yield* sites,
  } satisfies OwnInvoiceSummary;
}).pipe(Effect.withSpan("OwnInvoices.summary"));

/** The list as a file for a spreadsheet, all of it at once. */
export const file = Effect.fn("OwnInvoices.file")(function* (session: CustomerSession, selection: OwnInvoiceSelection) {
  const entries = yield* find(selection);
  const modules = yield* Modules.namedOpenly;
  return yield* OwnFiles.table(session, "invoices", OwnInvoiceColumn.literals, (words) =>
    Array.map(entries, (entry): Readonly<Record<OwnInvoiceColumn, Cell>> => ({
      number: { _tag: "Text", value: entry.number ?? "" },
      issuedOn: { _tag: "Day", value: entry.issuedOn },
      dueOn: { _tag: "Day", value: entry.dueOn },
      contents: { _tag: "Text", value: purchasesName(words, entry.about) },
      gateway: { _tag: "Text", value: paidWithIn(words, { modules, translate: words.translate }, entry) },
      status: { _tag: "InvoiceStatus", value: entry.status },
      amount: { _tag: "Money", value: entry.total },
      outstanding: { _tag: "Money", value: entry.balance },
    })),
  );
});

/** How much of what comes is told. The outlook of the renewals has the rest. */
const mostScheduled = 8;

const byDay = Order.mapInput(Order.String, ({ day }: Scheduled) => day);

/** What comes next by itself: charges for what is unpaid, and the invoices for what renews itself. */
export const scheduled = Effect.fn("OwnInvoices.scheduled")(function* (session: CustomerSession) {
  const { settings, today } = yield* Office;
  const { customer } = yield* Account;
  const { invoices } = yield* owed;
  const unpaid = Array.flatMap(
    invoices,
    ({ balance: amount, charge, dueOn, hold, id, number, status }): ReadonlyArray<Scheduled> => {
      const about = { _tag: "Invoice", id, number, status, dueOn, hold } as const;
      if (charge !== null) return [{ ...charge, step: "charge", about, amount }];
      return hold === null && dueOn >= today
        ? [{ day: dueOn, step: "due", about, method: null, next: null, amount }]
        : [];
    },
  );
  const coming = Array.flatMap(
    yield* Outlook.invoiced(session),
    ({ amount, day, invoicedOn, methods: [method = null, next = null], what }): ReadonlyArray<Scheduled> => {
      const about = { _tag: "Renewal", what } as const;
      const each = { about, amount };
      return [
        { ...each, day: invoicedOn, step: "invoice", method: null, next: null },
        method === null
          ? { ...each, day, step: "due", method, next }
          : {
              ...each,
              day: firstCharge({ dueOn: day, issuedOn: invoicedOn }, settings, customer),
              step: "charge",
              method,
              next,
            },
      ];
    },
  );
  return Array.take(Array.sort([...unpaid, ...coming], byDay), mostScheduled);
});
