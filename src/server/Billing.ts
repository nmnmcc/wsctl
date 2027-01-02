/** Invoices, payments and credit as customers and staff see them, and what staff do with them by hand. */
import { eq } from "drizzle-orm";
import { Array, Effect, Option, Order, pipe, Predicate, Record, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { type CreditNoteInput, type DebitNoteInput, restOf, type TimeLeft } from "#domain/Corrections";
import { Recurring } from "#domain/Cycle";
import * as Discount from "#domain/Discount";
import { syntaxesOf } from "#domain/Electronic";
import { type Hold, isPaying } from "#domain/Hold";
import type { ActivityId, CorrectionId, CustomerId, InvoiceId, PayableId } from "#domain/Ids";
import type {
  InvoiceEdit,
  InvoiceView,
  StaffInvoiceEntry,
  StaffInvoiceView,
  UnderWay,
  Withdrawal,
} from "#domain/Invoices";
import type { GatewayName } from "#domain/Modules";
import type { Money } from "#domain/Money";
import { type InParts, oneMore, pageOf } from "#domain/Page";
import { kindOf, type OfferedWay, type WaysToPay } from "#domain/Payments";
import { divided } from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import * as Tax from "#domain/Tax";
import { resolve, type Translated } from "#domain/Translated";
import { LinesInput, type LinesSum } from "#domain/WrittenLines";
import { itemized, shown } from "#localization/Sums";

import type * as Ahead from "./Ahead.ts";
import * as Assessing from "./Assessing.ts";
import * as Billables from "./Billables.ts";
import * as Clearing from "./Clearing.ts";
import * as Corrections from "./Corrections.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, naming } from "./database/Search.ts";
import * as Debits from "./Debits.ts";
import * as DomainExtras from "./DomainExtras.ts";
import * as Domains from "./Domains.ts";
import * as Electronic from "./Electronic.ts";
import * as Invoices from "./Invoices.ts";
import * as Issuing from "./Issuing.ts";
import { mailCustomer } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Logs from "./Logs.ts";
import * as Mergers from "./Mergers.ts";
import {
  Account,
  accountMoney,
  accountWording,
  among,
  asked,
  auditAccount,
  ofAccount,
  Office,
  operation,
  withAccount,
} from "./Operation.ts";
import * as Payables from "./Payables.ts";
import * as Payments from "./Payments.ts";
import * as Pricing from "./Pricing.ts";
import * as ReceiptAddresses from "./ReceiptAddresses.ts";
import { disputeAmong, ofCustomer, ofDispute, ofInvoice, ofOrder, ofTicket } from "./Reference.ts";
import * as Services from "./Services.ts";
import * as Several from "./Several.ts";
import * as Taxes from "./Taxes.ts";
import * as TaxReporting from "./TaxReporting.ts";
import * as TicketSight from "./TicketSight.ts";
import { type Wording, wordingFor } from "./Wording.ts";

/** Runs an effect on the locked account of the customer whose invoice it is. */
export const withOwnerOf =
  (id: InvoiceId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { customerId } = yield* asked(
        writer.query.invoices.findFirst({ where: { id }, columns: { customerId: true } }),
      );
      return yield* withAccount(customerId)(effect);
    });

/** Does something to each of several invoices, whose customers may be others, and answers what was refused. */
export const onEach = <A, E, R>(ids: ReadonlyArray<InvoiceId>, does: (id: InvoiceId) => Effect.Effect<A, E, R>) =>
  Several.each(ids, (id) => operation(withOwnerOf(id)(does(id))));

/** Whose invoices some are, with those of each. */
export const ownersOf = Effect.fn("Billing.ownersOf")(function* (ids: ReadonlyArray<InvoiceId>) {
  const { read } = yield* Database;
  const found = yield* read.query.invoices
    .findMany({
      where: { id: { in: [...ids] } },
      columns: { id: true, customerId: true },
      orderBy: { dueOn: "asc", id: "asc" },
    })
    .pipe(Effect.orDie);
  return Array.map(Record.toEntries(Array.groupBy(found, ({ customerId }) => customerId)), ([id, invoices]) => ({
    id,
    invoices: Array.map(invoices, Struct.get("id")),
  }));
});

/** What the customer is asked for, which is nothing once an invoice is settled. */
export const balanceOf = (invoice: Pick<Ledger.Invoice, "credit" | "paid" | "payable" | "status">): Amount.Amount =>
  invoice.status === "unpaid" ? Ledger.balanceOf(invoice) : Amount.zero;

/** Customers do not see what has no number yet, or never got one. */
export const issued = { number: { isNotNull: true } } as const;

/** What the lists read of an invoice. */
export const ofEntry = {
  columns: {
    id: true,
    number: true,
    status: true,
    hold: true,
    issuedOn: true,
    dueOn: true,

    isFinal: true,
    total: true,
    payable: true,
    paid: true,
    credit: true,
  },
  with: { customer: ofCustomer },
} as const;

type Listed = Pick<Ledger.Invoice, keyof (typeof ofEntry)["columns"]> & {
  readonly customer: StaffInvoiceEntry["customer"] & {
    readonly money: StaffInvoiceEntry["total"]["currency"];
  };
};

/** A line of a list, for staff, without what it is for. Customers get the same without themselves. */
export const entryOf = (
  invoice: Listed,
): Omit<StaffInvoiceEntry, "about" | "isDisputed" | "last" | keyof Ahead.Ahead> => {
  const { money: currency, ...customer } = invoice.customer;
  return {
    ...Struct.pick(invoice, ["id", "number", "status", "issuedOn", "dueOn"]),
    total: { amount: invoice.total, currency },
    balance: { amount: balanceOf(invoice), currency },
    isProforma: Predicate.isNotNull(invoice.number) && !invoice.isFinal,
    hold: invoice.hold?._tag ?? null,
    customer,
  };
};

/** The payment that is waited for. Nobody but the customer knows of a transfer, so it has no name yet. */
export const awaitedOf = Effect.fnUntraced(function* (hold: Hold | null) {
  if (hold?._tag === "Transfer") {
    return { gateway: hold.gateway, reference: null, on: null, until: hold.until } satisfies UnderWay;
  }
  if (hold?._tag !== "Payment") return null;
  const on = hold.reference === null ? null : yield* Debits.dayOf(hold.reference);
  return { ...Struct.pick(hold, ["gateway", "reference", "until"]), on } satisfies UnderWay;
});

const find = Effect.fnUntraced(function* (id: InvoiceId, customerId?: CustomerId) {
  const { read } = yield* Database;
  return yield* asked(
    read.query.invoices.findFirst({
      where: { id, customerId: given(customerId), ...(customerId === undefined ? {} : issued) },
      with: {
        customer: {
          ...ofCustomer,
          columns: { ...ofCustomer.columns, credit: true, currency: true, gateway: true, groupId: true },
        },
        orders: { ...ofOrder, orderBy: { id: "asc" } },
        replacedBy: ofInvoice,
        replaces: { ...ofInvoice, orderBy: { id: "asc" } },
        objection: ofTicket,
        tickets: { ...ofTicket, orderBy: { id: "desc" }, limit: 5 },
        agreedIn: ofTicket,
        items: { orderBy: { id: "asc" } },
        corrections: { orderBy: { id: "asc" } },
        clearances: { columns: { correctionId: true }, where: { isHeld: true } },
        allocations: {
          orderBy: { transactionId: "asc" },
          with: { transaction: { with: { ...Ledger.withShares, disputes: ofDispute } } },
        },
        // One that a link is for is made by somebody else.
        jointPayments: { columns: { id: true }, where: { link: false }, orderBy: { id: "desc" }, limit: 1 },
      },
    }),
  );
});
type Found = Effect.Success<ReturnType<typeof find>>;

/** Which of some ways take what is owed for some invoices, and how much, beginning with the one that was chosen for them. */
export const offered = Effect.fnUntraced(function* (
  names: ReadonlyArray<GatewayName>,
  customer: Pick<Found["customer"], "currency" | "gateway" | "groupId">,
  /** What was told of it before holds for a while. Nothing was if it is not there yet. */
  id: PayableId | null,
  invoices: ReadonlyArray<Pick<Ledger.Invoice, "gateway" | "ways">>,
  owed: Money,
) {
  const taking = yield* Payments.offeredFor(customer, invoices, owed.amount);
  const some = Array.filter(taking, (name) => Array.contains(names, name));
  const ways = yield* Effect.forEach(yield* Payments.seen(some), (way) =>
    Effect.map(Payments.conversionOf(id, way.gateway, owed), (converted): OfferedWay => ({
      ...way,
      converts: Option.getOrNull(Option.map(converted, ({ rate, taken }) => ({ currency: taken.currency, rate }))),
    })),
  );
  // An invoice proposes the way to pay that its order asked for, or else the one that the customer prefers.
  const isChosen = (name: string) => Array.some(invoices, ({ gateway }) => (gateway ?? customer.gateway) === name);
  return Array.sort(
    ways,
    Order.mapInput(Order.Boolean, ({ gateway }: OfferedWay) => !isChosen(gateway)),
  );
});

/** The ways to pay some invoices now, with what each takes of what is owed for all of them. */
export const waysFor = Effect.fnUntraced(function* (
  customer: Pick<Found["customer"], "credit" | "currency" | "gateway" | "groupId" | "id">,
  id: PayableId | null,
  invoices: ReadonlyArray<Parameters<typeof Ledger.creditFor>[0]>,
  owed: Money,
) {
  const gateways = yield* offered(yield* Payments.available, customer, id, invoices, owed);
  const methods = yield* Payments.methodsOf(customer);
  const paying = yield* Payments.payingWays;
  return {
    gateways,
    payMethods: Array.filter(
      methods,
      ({ gateway }) => Array.some(gateways, (way) => way.gateway === gateway) && Array.contains(paying, gateway),
    ),
    credit: Amount.min(
      customer.credit,
      Amount.sumAll(Array.map(invoices, (invoice) => Ledger.creditFor(invoice, customer.credit))),
    ),
  } satisfies WaysToPay;
});

/** The lines that the invoice itself has. Those that a debit note added are on the note. */
const own = ({ correctionId }: Invoices.Item) => Predicate.isNull(correctionId);

/** The words of an invoice, which are those of whoever it is written to. */
const wordingOf = ({ buyer, language }: Pick<Found, "buyer" | "language">) =>
  Effect.flatMap(Office, ({ settings }) => wordingFor({ language, region: buyer.country, timeZone: null }, settings));

const viewOf = Effect.fnUntraced(function* (invoice: Found) {
  const { settings } = yield* Office;
  const wording = yield* wordingOf(invoice);
  const lines = shown(invoice, Array.filter(invoice.items, own), wording);
  // The names of the taxes are in the language of the invoice, as they are in print.
  const translate = (name: Translated) => resolve(name, [invoice.language, settings.language]);
  const entry = Struct.omit(entryOf(invoice), ["customer"]);
  const isHeld = (id: CorrectionId | null) => Array.some(invoice.clearances, ({ correctionId }) => correctionId === id);
  return {
    ...entry,
    ...Struct.pick(invoice, [
      "paidOn",
      "seller",
      "buyer",
      "fields",
      "subtotal",
      "taxInclusive",
      "paid",
      "credit",
      "notes",
      "purchaseOrder",
    ]),
    ...Struct.pick(invoice, ["replacedBy", "replaces"]),
    supplyPlace: Issuing.supplyPlaceOf(invoice),
    lines: Array.zipWith(lines, Tax.ratesByLine(Corrections.policyOf(invoice), lines), (item, taxRate) => ({
      ...Struct.pick(item, ["id", "description", "amount", "code", "fields", "taxable"]),
      taxRate,
      period: Electronic.periodOf(item),
      // What several lines come to that are written as one is not explained by those of the first.
      parts: Amount.sumAll(Array.map(item.parts, Struct.get("amount"))) === item.amount ? item.parts : [],
    })),
    taxes: Tax.charges(invoice, translate),
    corrections: Array.map(invoice.corrections, ({ electronic, ...correction }) => ({
      ...Struct.pick(correction, ["id", "kind", "number", "issuedOn", "reason", "total"]),
      einvoice: electronic?.format ?? null,
      syntaxes: syntaxesOf(electronic),
      isHeld: isHeld(correction.id),
    })),
    payments: Array.map(invoice.allocations, ({ amount, transaction }) => Ledger.movementFrom(transaction, amount)),
    ways:
      invoice.status === "unpaid" && !isPaying(invoice.hold?._tag)
        ? yield* waysFor(invoice.customer, invoice.id, [invoice], entry.balance)
        : null,
    together: invoice.status === "unpaid" ? (invoice.jointPayments[0]?.id ?? null) : null,
    einvoice: invoice.electronic?.format ?? null,
    syntaxes: syntaxesOf(invoice.electronic),
    isHeld: isHeld(null),
  } satisfies InvoiceView;
});

/** What has happened to an invoice, the latest first, with each attempt to pay it. */
export const log = Effect.fn("Billing.log")(function* (id: InvoiceId, { before, limit }: InParts<ActivityId> = {}) {
  const { read } = yield* Database;
  yield* asked(read.query.invoices.findFirst({ where: { id }, columns: { id: true } }));
  const found = yield* read.query.activities.findMany({
    ...Logs.entry,
    where: { id: after(before), RAW: ({ names }) => naming(names, [id]) },
    limit: oneMore({ limit }),
  });
  return pageOf(Array.map(found, Logs.entryOf), { limit });
});

/** An invoice of the account as it is written. */
export const view = Effect.fn("Billing.view")(function* (id: InvoiceId) {
  const { customer } = yield* Account;
  return yield* viewOf(yield* find(id, customer.id));
});

type Shared = Pick<Ledger.Invoice, "credit" | "language" | "paid" | "payable" | "taxInclusive" | keyof Tax.Totals>;

/** What is net and what is tax of several invoices, as long as all that they come to is still to be paid. */
export const sharesOf = Effect.fnUntraced(function* (invoices: ReadonlyArray<Shared>) {
  const { settings } = yield* Office;
  const isWhole = Array.every(invoices, (invoice) => Ledger.balanceOf(invoice) === invoice.total);
  if (!isWhole || !Array.isReadonlyArrayNonEmpty(invoices)) return null;
  return Tax.together(
    Array.map(invoices, (invoice) => ({
      ...Struct.pick(invoice, ["subtotal", "taxInclusive"]),
      taxes: Tax.charges(invoice, (name) => resolve(name, [invoice.language, settings.language])),
    })),
  );
});

/** Whether a line is for a time that would be billed again if nobody has to pay for it any more. */
const coversTime = ({ kind, periodStart }: Pick<Invoices.Item, "kind" | "periodStart">) =>
  Predicate.isNotNull(periodStart) &&
  Array.contains(["service", "domain_register", "domain_transfer", "domain_renew", "domain_extra", "usage"], kind);
const covering = Array.filter<Invoices.Item>(coversTime);

/**
 * What can be paid back of a payment: no more than the invoice has left of it, nor than it and the customer still hold.
 */
const refundableOf = (
  { customer, ...invoice }: Found,
  { invoiceId, transaction }: Pick<Found["allocations"][number], "invoiceId" | "transaction">,
) =>
  kindOf(transaction) !== "payment"
    ? Amount.zero
    : pipe(
        Ledger.leftOf(transaction).parts,
        Array.filter((part) => part.invoiceId === invoiceId),
        Array.map(Struct.get("amount")),
        Amount.sumAll,
        (left) => Amount.min(left, Amount.sum(Ledger.heldBy(invoice), customer.credit)),
      );

/** The orders of an invoice of which something was never accepted or set up, and that nobody has withdrawn. */
export const waitingOrders = Effect.fn("Billing.waitingOrders")(function* (invoiceId: InvoiceId) {
  const { read } = yield* Database;
  return yield* read.query.orders.findMany({
    ...ofOrder,
    where: {
      invoiceId,
      status: { in: ["pending", "active"] },
      OR: [
        { status: "pending" },
        { services: { status: "pending" } },
        // A domain that its registrar was told to get comes all the same.
        { domains: { status: "pending", orderedFrom: { isNull: true } } },
      ],
    },
    orderBy: { id: "asc" },
  });
});

/** An invoice as staff see it. */
/** Whether nothing on an invoice belongs to its customer, such as a service or what was noted for them. */
export const isForOthers = ({ items }: { readonly items: ReadonlyArray<Pick<Invoices.Item, "billableId" | "kind">> }) =>
  Array.every(items, ({ billableId, kind }) => kind === "manual" && Predicate.isNull(billableId));

/** What staff see of a draft beside what it says. */
const beforeIssue = Effect.fnUntraced(function* (draft: Pick<Ledger.Invoice, "id" | "items" | "writtenAt">) {
  const { customer } = yield* Account;
  return {
    writtenAt: draft.writtenAt,
    credit: yield* accountMoney(yield* Mergers.shareOf(customer.credit, draft)),
    usesCredit: yield* Invoices.appliesCredit,
    isForOthers: isForOthers(draft),
  };
});

export const staffView = Effect.fn("Billing.staffView")(function* (id: InvoiceId) {
  const invoice = yield* find(id);
  const waiting = yield* waitingOrders(id);
  // Each line stands by itself, as it can be taken back by itself. The page has the custom fields below it.
  const rates = Tax.ratesByLine(Corrections.policyOf(invoice), invoice.items);
  const told = itemized(
    { groupsLines: false, seller: invoice.seller },
    Array.zipWith(invoice.items, rates, (item, taxRate) => ({ ...item, code: "", fields: [], taxRate })),
    yield* wordingOf(invoice),
  );
  const tickets = Array.dedupeWith(
    [...Array.fromNullishOr(invoice.objection), ...Array.fromNullishOr(invoice.agreedIn), ...invoice.tickets],
    (one, other) => one.id === other.id,
  );
  const seen = yield* TicketSight.among(Array.map(tickets, Struct.get("id")));
  return {
    ...(yield* viewOf(invoice)),
    customer: entryOf(invoice).customer,
    language: invoice.language,
    hold: invoice.hold,
    gateway: invoice.gateway,
    taxRecords: yield* TaxReporting.recordsOf(id),
    clearances: yield* Clearing.viewOf(id),
    draft: invoice.status === "draft" ? yield* ofAccount(invoice.customerId)(beforeIssue(invoice)) : null,
    orders: Array.map(invoice.orders, (order) => ({
      ...order,
      isPending: Array.some(waiting, ({ id: each }) => each === order.id),
    })),
    tickets: Array.filter(tickets, ({ id: each }) => Array.contains(seen, each)),
    lines: Array.map(Array.zip(invoice.items, told), ([item, { period, quantity, taxRate, unitPrice, what }]) => ({
      taxRate,
      ...Struct.pick(item, [
        "id",
        "kind",
        "description",
        "fields",
        "amount",
        "code",
        "taxable",
        "taxClassId",
        "parts",
        "standing",
        "credited",
      ]),
      what,
      quantity,
      unitPrice,
      period: Electronic.periodOf(item),
      isTimed: period !== "",
      ...Struct.pick(item, ["serviceId", "domainId", "correctionId"]),
      coversTime: coversTime(item),
    })),
    payments: Array.map(invoice.allocations, (allocation) => ({
      ...Ledger.movementFrom(allocation.transaction, allocation.amount),
      ...Struct.pick(allocation.transaction, ["note", "isStruck", "fee"]),
      refundable: refundableOf(invoice, allocation),
      dispute: disputeAmong(allocation.transaction.disputes, invoice.customer.money),
    })),
  } satisfies StaffInvoiceView;
});

/**
 * Has something billed again whose line was withdrawn, beside the others that were. What was used is so by itself, as
 * soon as no line bills it.
 */
const rebill = Effect.fnUntraced(function* (line: Invoices.Item, withdrawn: ReadonlyArray<Invoices.Item>) {
  const { domainExtraId, domainId, serviceId } = line;
  if (Predicate.isNotNull(serviceId)) yield* Services.rebill(yield* Services.serviceFrom(serviceId), [line]);
  if (Predicate.isNotNull(domainId)) yield* Domains.rebill(yield* Domains.domainFrom(domainId), [line]);
  if (Predicate.isNotNull(domainExtraId)) yield* DomainExtras.dropped(domainExtraId, line, withdrawn);
});

/** Takes back the time that lines have paid for which were withdrawn. */
export const dueAgain = (lines: ReadonlyArray<Invoices.Item>) =>
  Effect.forEach(
    covering(lines),
    Effect.fnUntraced(function* (line) {
      const { domainId, serviceId } = line;
      if (Predicate.isNotNull(serviceId)) yield* Services.retract(serviceId, [line]);
      if (Predicate.isNotNull(domainId)) yield* Domains.retract(domainId, [line]);
    }),
    { discard: true },
  );

/** Has everything billed again whose lines were withdrawn. */
export const rebillAll = (lines: ReadonlyArray<Invoices.Item>) =>
  Effect.andThen(
    Effect.forEach(covering(lines), (line) => rebill(line, lines), { discard: true }),
    Billables.release(lines),
  );

/**
 * Writes a draft or a proforma anew. What a line was for that is
 * taken off would otherwise never be invoiced, so it is billed again. Staff
 * who want to give it away let the line cost nothing.
 */
export const edit = Effect.fn("Billing.edit")(function* (id: InvoiceId, input: InvoiceEdit) {
  const invoice = yield* Ledger.invoiceOf(id);
  yield* Invoices.edit({ id, ...input });
  yield* rebillAll(Array.filter(invoice.items, (item) => !Array.some(input.lines, (line) => line.id === item.id)));
});

/** Gives the customer what a line was for that was waived. */
const give = Effect.fnUntraced(function* ({ domainExtraId, domainId, serviceId }: Invoices.Item) {
  if (Predicate.isNotNull(serviceId)) yield* Services.paid(serviceId);
  if (Predicate.isNotNull(domainId)) yield* Domains.paid(domainId);
  if (Predicate.isNotNull(domainExtraId)) yield* DomainExtras.paid(domainExtraId);
});

/**
 * What was billed for a time would neither be paid nor ever be invoiced again
 * once it is taken back, so whoever does it decides about that time.
 */
const fateOf = Effect.fnUntraced(function* (lines: ReadonlyArray<Invoices.Item>, time: TimeLeft) {
  if (Array.isReadonlyArrayEmpty(covering(lines))) return "withdrawn";
  if (Predicate.isNull(time)) return yield* Ledger.refuse("invoice_covers_time");
  return time === "waived" ? "waived" : "withdrawn";
});

const decided = (lines: ReadonlyArray<Invoices.Item>, fate: "waived" | "withdrawn") =>
  Effect.andThen(
    fate === "waived" ? Effect.forEach(covering(lines), give, { discard: true }) : rebillAll(lines),
    // Nothing is left to be paid of what has no time to come.
    Services.relieve(Array.filter(lines, (line) => line.kind === "usage" || !coversTime(line))),
  );

/** Withdraws an invoice that is not paid. */
export const cancel = Effect.fn("Billing.cancel")(function* (
  id: InvoiceId,
  { notify, reason, time }: Pick<Withdrawal, "notify" | "reason"> & { readonly time: TimeLeft },
) {
  const invoice = yield* Ledger.invoiceOf(id);
  const { messages } = yield* accountWording;
  const lines = Corrections.billedOf(invoice);
  const fate = yield* fateOf(lines, time);
  yield* Invoices.withdraw(invoice, fate, reason === "" ? messages.invoice.withdrawn : reason, notify);
  yield* decided(lines, fate);
});

/**
 * Deletes a draft as if it had never been written, as it was never in the
 * books. What it billed is invoiced again later. An invoice that was issued
 * stays: it is cancelled, or taken back with a credit note.
 */
export const removeDraft = Effect.fn("Billing.removeDraft")(function* (id: InvoiceId) {
  const writer = yield* Writer;
  const invoice = yield* Ledger.invoiceOf(id);
  if (invoice.status !== "draft") return yield* Ledger.refuse("invoices_stay");
  yield* rebillAll(invoice.items);
  yield* writer.delete(tables.invoices).where(eq(tables.invoices.id, id));
  return yield* auditAccount({ _tag: "DraftDeleted", total: yield* accountMoney(invoice.total) });
});

/** What lines come to with the taxes of whoever is to pay them, and what of them is to be paid again. */
export const sumLines = Effect.fn("Billing.sumLines")(function* ({ deposit, lines, payer }: LinesInput) {
  const { read } = yield* Database;
  const renewing = Array.flatMap(lines, ({ renewal }) => Array.fromNullishOr(renewal));
  const products = yield* read.query.products.findMany({
    where: { id: { in: Array.map(renewing, Struct.get("productId")) } },
    columns: { id: true, taxable: true, taxClassId: true },
  });
  const summed = Effect.fnUntraced(function* (buyer: Assessing.Payer, terms: Discount.Terms, { translate }: Wording) {
    const { taxes } = buyer;
    const totals = yield* Assessing.totals(buyer, lines);
    const parts = Predicate.isNull(deposit) ? null : divided(lines, deposit);
    const renewed = Array.flatMap(renewing, ({ amount, cycle, productId }) =>
      pipe(
        Array.findFirst(products, ({ id }) => id === productId),
        Option.map(({ taxable, taxClassId }) => ({
          cycle,
          taxable,
          taxClassId,
          amount: Discount.due(Discount.agree(amount), terms, { taxable, taxClassId }),
        })),
        Option.toArray,
      ),
    );
    return {
      ...Struct.pick(totals, ["isEstimate", "subtotal", "total"]),
      taxes: Tax.charges(totals, translate),
      taxInclusive: taxes.inclusive,
      deposit:
        Predicate.isNull(deposit) || Predicate.isNull(parts)
          ? null
          : {
              ...deposit,
              now: (yield* Assessing.totals(buyer, parts.now)).total,
              rest: (yield* Assessing.totals(buyer, parts.rest)).total,
            },
      renewals: Array.flatMap(Recurring.literals, (cycle) => {
        const those = Array.filter(renewed, (line) => line.cycle === cycle);
        return Array.isReadonlyArrayEmpty(those)
          ? []
          : [{ cycle, ...Struct.pick(Tax.estimate(taxes, those), ["isEstimate", "total"]) }];
      }),
    } satisfies LinesSum;
  });
  return yield* LinesInput.fields.payer.match(payer, {
    Customer: ({ id }) =>
      ofAccount(id)(
        Effect.gen(function* () {
          const buyer = yield* Effect.flatMap(Account, ({ customer }) => Pricing.buyerOf(customer));
          return yield* summed(buyer, buyer.terms, buyer.wording);
        }),
      ),
    Prospect: ({ address, currency, language, taxId }) =>
      Effect.gen(function* () {
        const { settings } = yield* Office;
        const { relief, taxes } = yield* Taxes.of({
          address,
          taxId,
          confirmedTaxId: null,
          taxExempt: false,
        });
        const wording = yield* wordingFor({ language, region: address?.country ?? null, timeZone: null }, settings);
        return yield* summed({ id: null, currency, taxes }, { discount: Rate.zero, relief }, wording);
      }),
  });
});

/** Takes back chosen lines of an invoice, or parts of them. What was paid for them becomes credit. */
export const credit = Effect.fn("Billing.credit")(function* (
  id: InvoiceId,
  { lines, notify, reason, time }: CreditNoteInput,
) {
  const invoice = yield* Ledger.invoiceOf(id);
  if (!invoice.isFinal) return yield* Ledger.refuse("invoice_not_final");
  const billed = Corrections.billedOf(invoice);
  const taken = yield* Effect.forEach(lines, ({ amount, id: itemId }) =>
    Effect.map(among(billed, itemId), (item) => ({ item, amount })),
  );
  const whole = pipe(
    taken,
    Array.filter(({ amount, item }) => amount === restOf(item)),
    Array.map(Struct.get("item")),
  );
  const fate = yield* fateOf(whole, time);
  const correctionId = yield* Corrections.credit(invoice, taken, reason, fate);
  yield* Ledger.settle(yield* Ledger.again(invoice), "InvoiceReduced");
  if (invoice.status === "paid" && fate === "withdrawn") yield* dueAgain(whole);
  yield* decided(whole, fate);
  if (notify) yield* Invoices.announce("CreditNoteIssued", correctionId);
  return correctionId;
});

/** Adds something to an invoice that was issued, which has to be paid again as far as it is not covered. */
export const debit = Effect.fn("Billing.debit")(function* (
  id: InvoiceId,
  { due, lines, notify, reason }: DebitNoteInput,
) {
  const { today } = yield* Office;
  const invoice = yield* Ledger.invoiceOf(id);
  if (!invoice.isFinal) return yield* Ledger.refuse("invoice_not_final");
  if (invoice.status !== "unpaid" && invoice.status !== "paid") return yield* Ledger.refuse("invoice_not_unpaid");
  if (Ledger.fundsOf(invoice) > 0) return yield* Ledger.refuse("invoice_sells_credit");
  if (due < today) return yield* Ledger.refuse("due_too_early");
  const correctionId = yield* Corrections.debit(
    invoice,
    Array.map(lines, (line) => ({ kind: "manual" as const, ...line })),
    reason,
    due,
  );
  const changed = yield* Ledger.again(invoice);
  const open = changed.status === "paid" ? yield* Ledger.reopen(changed, due) : yield* Ledger.extend(changed, due);
  yield* Invoices.payFromCredit(open);
  if (notify) yield* Invoices.announce("DebitNoteIssued", correctionId);
  return correctionId;
});

/**
 * Pays something with so much of the credit of its customer as it can take, but no more than an amount, and tells how
 * much. What was said about the receipt of an earlier attempt to pay it does not hold for this one.
 */
const takeCredit = Effect.fnUntraced(function* (
  id: PayableId,
  most: Amount.Amount,
  receipt: ReceiptAddresses.ReceiptAddress | null = null,
) {
  yield* ReceiptAddresses.note(id, receipt);
  const left = yield* Effect.reduce(
    yield* Payables.openOf(id),
    () => most,
    Effect.fnUntraced(function* (rest, invoice) {
      const amount = Amount.min(rest, Ledger.creditFor(invoice, yield* Ledger.creditNow));
      if (amount > 0) yield* Ledger.useCredit(invoice, amount);
      return Amount.subtract(rest, amount);
    }),
  );
  return Amount.subtract(most, left);
});

/** Pays something with the credit of its customer, as far as that goes. */
export const payFromCredit = Effect.fn("Billing.payFromCredit")(function* (
  id: PayableId,
  receipt?: ReceiptAddresses.ReceiptAddress | null,
) {
  const taken = yield* takeCredit(id, yield* Ledger.creditNow, receipt);
  return taken === 0 ? yield* Ledger.refuse("amount_exceeds_credit") : undefined;
});

/** The same with exactly so much, as what is left is paid in another way, and its customer has read how much that is. */
export const useCredit = Effect.fn("Billing.useCredit")(function* (id: PayableId, amount: Amount.Amount) {
  const taken = yield* takeCredit(id, amount);
  return taken < amount ? yield* Ledger.refuse("amount_exceeds_credit") : undefined;
});

/** Sends an invoice again, or the receipt if it is paid. */
export const resend = Effect.fn("Billing.resend")(function* (id: InvoiceId) {
  const invoice = yield* Ledger.invoiceOf(id);
  const { customerId, status } = invoice;
  if (status !== "paid" && status !== "unpaid") return yield* Ledger.refuse("invoices_transition");
  yield* mailCustomer(
    customerId,
    status === "paid" ? yield* Ledger.receiptOf(id) : { _tag: "InvoiceCreated", invoiceId: id },
  );
  return yield* auditAccount({ _tag: "InvoiceResent", ...Ledger.reference(invoice) });
});
