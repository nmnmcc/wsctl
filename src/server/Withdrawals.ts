/** Orders that staff refuse, with what becomes of the money, and how they come back or go for good. */
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Array, Boolean, Effect, Predicate, Result, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { Consequence } from "#domain/Consequences";
import { restOf } from "#domain/Corrections";
import { Refused } from "#domain/Errors";
import type { CorrectionId, DomainExtraId, DomainId, InvoiceId, OrderId, ServiceId } from "#domain/Ids";
import type { Withdrawal as Cancellation } from "#domain/Invoices";
import type { Refusal, WithdrawnStatus } from "#domain/Orders";
import {
  type DomainStatus,
  isLiveService,
  isOpenService,
  type RefusalReason,
  type ServiceStatus,
} from "#domain/Vocabulary";

import * as Acceptance from "./Acceptance.ts";
import * as Billing from "./Billing.ts";
import { foretold } from "./Consequences.ts";
import * as Corrections from "./Corrections.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Domains from "./Domains.ts";
import * as Failures from "./Failures.ts";
import * as FirstPayments from "./FirstPayments.ts";
import * as Holds from "./Holds.ts";
import * as Invoices from "./Invoices.ts";
import { mailCustomer, provision } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Management from "./Management.ts";
import {
  Account,
  accountMoney,
  accountWording,
  asked,
  auditAccount,
  inquiry,
  ofAccount,
  Office,
  operation,
} from "./Operation.ts";
import { find, type Found, isUntouched, ownerOf, reference, withOwnerOf } from "./Orders.ts";
import * as OrderStates from "./OrderStates.ts";
import * as Payables from "./Payables.ts";
import * as Payments from "./Payments.ts";
import { ofCustomer, ofOrder } from "./Reference.ts";
import * as Renewals from "./Renewals.ts";
import * as Services from "./Services.ts";
import * as Stock from "./Stock.ts";
import * as TimeToPay from "./TimeToPay.ts";
import * as Transactions from "./Transactions.ts";

const isRunning = ({ status }: { readonly status: ServiceStatus }) => isLiveService(status);

const isPending = ({ status }: { readonly status: DomainStatus | ServiceStatus }) => status === "pending";

const isWithdrawn = ({ status }: Pick<Found, "status">) => status === "cancelled" || status === "fraud";

/** Some of what was ordered, such as what goes with an order that is withdrawn. */
interface Part {
  readonly services: ReadonlySet<ServiceId | null>;
  readonly domains: ReadonlySet<DomainId | null>;
}

/** The lines of an invoice that are about a part of an order, and the others. Extras are part of their domains. */
const divided = Effect.fnUntraced(function* (items: ReadonlyArray<Invoices.Item>, { domains, services }: Part) {
  const { read } = yield* Database;
  const found = yield* read.query.domainExtras.findMany({
    where: { domainId: { in: Array.filter([...domains], Predicate.isNotNull) } },
    columns: { id: true },
  });
  const extras = new Set<DomainExtraId | null>(Array.map(found, Struct.get("id")));
  return Array.partition(items, (item) =>
    services.has(item.serviceId) || domains.has(item.domainId) || extras.has(item.domainExtraId)
      ? Result.succeed(item)
      : Result.fail(item),
  );
});

/** How an order is withdrawn. Without a reason, nobody has said one. */
interface Withdrawal extends Pick<Refusal, "endsRunning"> {
  readonly reason?: RefusalReason;
}

/** Has those of some services never run that are not set up yet. Answers which these are. */
export const dropServices = Effect.fn("Withdrawals.dropServices")(function* (
  ids: ReadonlyArray<ServiceId>,
  status: WithdrawnStatus,
) {
  const writer = yield* Writer;
  const { services } = tables;
  const ended = yield* writer
    .update(services)
    .set({ status })
    .where(and(inArray(services.id, [...ids]), eq(services.status, "pending")))
    .returning({
      id: services.id,
      productId: services.productId,
      quantity: services.quantity,
      serverId: services.serverId,
    });
  yield* Failures.settleSetup(Array.map(ended, Struct.get("id")));
  yield* Effect.forEach(ended, Services.endAddons, { discard: true });
  yield* Stock.giveBack(ended);
  // An attempt to set it up may have left something at its server.
  yield* Effect.forEach(
    Array.filter(ended, ({ serverId }) => Predicate.isNotNull(serverId)),
    ({ id }) => provision(id, "terminateWithdrawn"),
    { discard: true },
  );
  return ended;
});

/** The same for domains that no registrar was told to get. */
export const dropDomains = Effect.fn("Withdrawals.dropDomains")(function* (
  ids: ReadonlyArray<DomainId>,
  status: WithdrawnStatus,
) {
  const writer = yield* Writer;
  const { domains } = tables;
  const unregistered = yield* writer
    .update(domains)
    // Whoever brings the order back pays for it or has it accepted once more, before a transfer begins again.
    .set({ status, codeAskedAt: null, transferFailure: null })
    .where(and(inArray(domains.id, [...ids]), eq(domains.status, "pending"), isNull(domains.orderedFrom)))
    .returning({ id: domains.id });
  yield* Effect.forEach(unregistered, ({ id }) => Domains.endExtras(id), { discard: true });
  return unregistered;
});

/**
 * Withdraws an order: whatever was not set up yet, and what is unpaid for it.
 * What runs already goes on and is owed for, unless it shall be deleted. So
 * does a domain that its registrar was told to get, unless it was stopped
 * before: it comes all the same, and the operator pays for it. Answers which
 * services and domains go with the order.
 */
export const withdraw = Effect.fn("Withdrawals.withdraw")(function* (id: OrderId, { endsRunning, reason }: Withdrawal) {
  const status = reason === "fraud" ? "fraud" : "cancelled";
  const order = yield* asked(find(id));
  if (isWithdrawn(order)) return yield* Ledger.refuse("order_not_pending");
  yield* OrderStates.become(eq(tables.orders.id, id), status);
  const ended = yield* dropServices(Array.map(order.services, Struct.get("id")), status);
  const unregistered = yield* dropDomains(Array.map(order.domains, Struct.get("id")), status);
  const running = Array.map(Array.filter(order.services, isRunning), Struct.get("id"));
  if (endsRunning)
    yield* Effect.forEach(running, (service) => provision(service, "terminateWithdrawn"), { discard: true });
  const gone: Part = {
    services: new Set([...Array.map(ended, Struct.get("id")), ...(endsRunning ? running : [])]),
    domains: new Set(Array.map(unregistered, Struct.get("id"))),
  };
  // What is unpaid of the order goes with it, apart from what stays.
  const own = order.invoice?.status === "unpaid" ? Corrections.billedOf(yield* Ledger.invoiceOf(order.invoice.id)) : [];
  const [, leaving] = yield* divided(own, {
    services: new Set(endsRunning ? [] : running),
    domains: new Set(Array.filter(Array.map(order.domains, Struct.get("id")), (domain) => !gone.domains.has(domain))),
  });
  const dropped = [
    // A change that was made stays, and is owed for.
    ...Array.filter(leaving, ({ upgradeId }) => upgradeId === null || order.upgrade?.appliedOn === null),
    // An order that came back has invoices besides its own.
    ...Array.flatten(yield* Effect.forEach(ended, ({ id: service }) => Services.openLines(service))),
    ...Array.flatten(yield* Effect.forEach(unregistered, ({ id: domain }) => Domains.openLines(domain))),
  ];
  const { messages } = yield* accountWording;
  yield* Invoices.unbill(dropped, messages.invoice.orderWithdrawn);
  // What was to be renewed with the order is billed as usual again.
  yield* Renewals.resume(
    Array.filter(dropped, ({ domainId, serviceId }) => !gone.services.has(serviceId) && !gone.domains.has(domainId)),
  );
  yield* auditAccount(
    reason === "fraud"
      ? { _tag: "OrderMarkedFraud", ...reference(order) }
      : { _tag: "OrderCancelled", ...reference(order), ...(reason === undefined ? {} : { cause: reason }) },
  );
  return gone;
});

/** Withdraws an order for the customer who placed it, together with its invoice. Afterwards only staff can. */
export const cancel = Effect.fn("Withdrawals.cancel")(function* (id: OrderId) {
  const order = yield* asked(find(id));
  if (!isUntouched(order)) return yield* Ledger.refuse("order_not_cancellable");
  // Nobody waits any more for money that was only announced.
  if (order.invoice !== null) yield* Holds.release(order.invoice.id);
  return yield* Effect.asVoid(withdraw(id, { endsRunning: false }));
});

/** What became of the money for an order that is withdrawn. */
interface Given {
  readonly correctionId: CorrectionId;
  readonly invoiceId: InvoiceId;
  /** How much is given back in all, and how much of that has gone back. The rest is credit. */
  readonly amount: Amount.Amount;
  readonly returned: Amount.Amount;
  /** What the payment provider is still to pay back. */
  readonly refunds: Effect.Success<ReturnType<typeof Payments.returnable>>;
}

const sumOf = (parts: Given["refunds"]) => Amount.sumAll(Array.map(parts, Struct.get("amount")));

/**
 * Takes back with a credit note what an order that is withdrawn was paid for. The money becomes credit, apart from what
 * goes back. Answers nothing if nothing was paid, or if it is kept.
 */
const giveBack = Effect.fnUntraced(function* (order: Found, gone: Part, money: Refusal["money"]) {
  if (money === "keep" || order.invoice?.status !== "paid") return null;
  const invoice = yield* Ledger.invoiceOf(order.invoice.id);
  const [taken] = yield* divided(Corrections.billedOf(invoice), gone);
  // What was free has nothing that could be taken back.
  const owed = Array.filter(taken, (item) => restOf(item) !== 0);
  if (Array.isReadonlyArrayEmpty(owed)) return null;
  const { messages } = yield* accountWording;
  const correctionId = yield* Corrections.credit(
    invoice,
    Array.map(owed, (item) => ({ item, amount: restOf(item) })),
    messages.invoice.orderWithdrawn,
    "withdrawn",
  );
  yield* Invoices.announce("CreditNoteIssued", correctionId);
  const amount = yield* Ledger.giveBack(yield* Ledger.again(invoice), order.number);
  const given: Given = { correctionId, invoiceId: invoice.id, amount, returned: Amount.zero, refunds: [] };
  if (money === "credit") return given;
  if (money === "provider") return { ...given, refunds: yield* Payments.returnable(invoice, amount) };
  const sent = yield* Payments.repayable(invoice, amount);
  yield* Effect.forEach(
    sent,
    (part) =>
      Payments.bookBack(part.payment, {
        amount: part.amount,
        way: { _tag: "External", reference: "" },
        invoiceId: invoice.id,
        reason: "",
        notify: false,
      }),
    { discard: true },
  );
  return { ...given, returned: sumOf(sent) };
});

/** Tells the customer of an order that it is withdrawn, and what became of the money. */
const tell = Effect.fnUntraced(function* (
  orderId: OrderId,
  { isMailed, message }: Pick<Refusal, "isMailed" | "message">,
  given: Pick<Given, "amount" | "returned"> | null,
) {
  if (!isMailed) return;
  const { customer } = yield* Account;
  const back =
    given === null
      ? null
      : {
          refund: yield* accountMoney(given.returned),
          credited: yield* accountMoney(Amount.subtract(given.amount, given.returned)),
        };
  yield* mailCustomer(customer.id, { _tag: "OrderCancelled", orderId, message, back });
});

/** The domains of an order whose transfers registrars can stop. */
const stoppable = (order: Found) => Effect.filter(order.domains, Domains.isStoppable);

/** Has registrars stop the transfers of an order, as nobody can once it is withdrawn. */
const stopTransfers = Effect.fnUntraced(function* (id: OrderId) {
  const { customerId, transfers } = yield* inquiry(
    Effect.gen(function* () {
      const owner = yield* ownerOf(id);
      const order = yield* ofAccount(owner)(asked(find(id)));
      if (isWithdrawn(order)) return yield* Ledger.refuse("order_not_pending");
      return { customerId: owner, transfers: yield* stoppable(order) };
    }),
  );
  // Whoever ordered them hears of the order, and not of each domain in it.
  yield* Effect.forEach(
    transfers,
    ({ id: domain }) => Management.recall({ customerId, id: domain }, "", () => Effect.void),
    { discard: true },
  );
});

/** Withdraws an order as staff have decided, and answers what became of the money. */
const settle = Effect.fnUntraced(function* (id: OrderId, { endsRunning, money, reason }: Refusal) {
  const order = yield* asked(find(id));
  return yield* giveBack(order, yield* withdraw(id, { endsRunning, reason }), money);
});

/** Whether the payment provider is still to pay something back. */
const isOwing = (given: Given | null): given is Given => given !== null && Array.isReadonlyArrayNonEmpty(given.refunds);

/** Has the payment provider pay back what it can, and tells the customer then, who reads what has happened. */
const payBack = Effect.fnUntraced(function* (id: OrderId, refusal: Refusal, given: Given) {
  const [sent, [failure]] = yield* Effect.partition(given.refunds, (part) =>
    Effect.as(
      Payments.refund(part.payment, {
        amount: part.amount,
        way: { _tag: "Gateway" },
        invoiceId: given.invoiceId,
        reason: "",
        notify: false,
      }),
      part,
    ),
  );
  yield* operation(withOwnerOf(id)(tell(id, refusal, { ...given, returned: sumOf(sent) })));
  if (failure === undefined) return undefined;
  return yield* failure._tag === "ModuleError"
    ? new Refused({ rule: "order_not_refunded", detail: failure.detail })
    : failure;
}, Effect.uninterruptible);

/** Refuses an order and gives back what was paid for it. It is refused even if the payment provider pays nothing back. */
export const refuse = Effect.fn("Withdrawals.refuse")(function* (id: OrderId, refusal: Refusal) {
  if (refusal.stopsTransfers) yield* stopTransfers(id);
  const given = yield* operation(
    withOwnerOf(id)(
      Effect.tap(settle(id, refusal), (settled) => (isOwing(settled) ? Effect.void : tell(id, refusal, settled))),
    ),
  );
  if (isOwing(given)) yield* payBack(id, refusal, given);
});

/** The same as if registrars had stopped the transfers that they can stop, for looking ahead. */
const imagined = Effect.fnUntraced(function* (id: OrderId, refusal: Refusal) {
  if (refusal.stopsTransfers) {
    const transfers = yield* stoppable(yield* asked(find(id)));
    yield* Effect.forEach(transfers, ({ id: domain }) => Domains.update(domain, { status: "pending" }), {
      discard: true,
    });
  }
  const given = yield* settle(id, refusal);
  yield* tell(id, refusal, given === null ? null : { ...given, returned: sumOf(given.refunds) });
  return given;
});

/**
 * What it would bring with it to refuse some orders: the credit notes, the invoices that go, and the mails. If none of them
 * can be refused, it is refused as the first of them is.
 */
export const foresee = Effect.fn("Withdrawals.foresee")(function* (ids: ReadonlyArray<OrderId>, refusal: Refusal) {
  const { read } = yield* Database;
  const orders = yield* inquiry(
    read.query.orders.findMany({ where: { id: { in: [...ids] } }, columns: { id: true, customerId: true } }),
  );
  return yield* foretold(
    Array.dedupe(Array.map(orders, Struct.get("customerId"))),
    Effect.gen(function* () {
      const tried = yield* Effect.forEach(orders, ({ id }) => Effect.result(withOwnerOf(id)(imagined(id, refusal))));
      const [settled, failures] = Array.partition(tried, (each) => each);
      const [failure] = failures;
      if (failure !== undefined && Array.isReadonlyArrayEmpty(settled)) return yield* failure;
      const notes = yield* read.query.corrections.findMany({
        where: { id: { in: Array.map(Array.filter(settled, Predicate.isNotNull), Struct.get("correctionId")) } },
        columns: { number: true, total: true },
        with: { invoice: { columns: {}, with: { customer: ofCustomer } } },
        orderBy: { id: "asc" },
      });
      return Array.map(notes, ({ invoice: { customer }, number, total }): Consequence => ({
        _tag: "CreditNote",
        number,
        of: { amount: total, currency: customer.money },
      }));
    }),
  );
});

/** Cancels an invoice that is not paid, and the orders that wait for it if nobody wants them any more either. */
export const cancelInvoice = Effect.fn("Withdrawals.cancelInvoice")(function* (
  invoiceId: InvoiceId,
  { time, ...cancellation }: Cancellation,
) {
  if (time !== "dropped") return yield* Billing.cancel(invoiceId, { ...cancellation, time });
  yield* Billing.cancel(invoiceId, { ...cancellation, time: "rebilled" });
  // What was never set up is not invoiced again, as it goes with its order.
  const waiting = yield* Billing.waitingOrders(invoiceId);
  return yield* Effect.forEach(waiting, ({ id }) => withdraw(id, { endsRunning: false }), { discard: true });
});

/** Those of some orders that are cancelled now, as something that this brings with it. */
export const cancelledAmong = Effect.fn("Withdrawals.cancelledAmong")(function* (
  orders: ReadonlyArray<{ readonly id: OrderId }>,
) {
  const { read } = yield* Database;
  const cancelled = yield* read.query.orders.findMany({
    ...ofOrder,
    where: { id: { in: Array.map(orders, Struct.get("id")) }, status: "cancelled" },
    orderBy: { id: "asc" },
  });
  return Array.map(cancelled, (order): Consequence => ({ _tag: "Order", order }));
});

/** What it would bring with it to cancel an invoice. */
export const foreseeCancelling = Effect.fn("Withdrawals.foreseeCancelling")(function* (
  id: InvoiceId,
  cancellation: Cancellation,
) {
  const { consequences, seen } = yield* Transactions.witnessed(
    yield* Payables.ownerOf(id),
    [id],
    Effect.gen(function* () {
      const waiting = yield* Billing.waitingOrders(id);
      yield* cancelInvoice(id, cancellation);
      return yield* cancelledAmong(waiting);
    }),
  );
  return [
    ...seen,
    // That nobody is charged for an invoice which is gone goes without saying.
    ...Array.filter(consequences, ({ _tag }) => _tag !== "Uncharged"),
  ];
});

/** The services that never ran and were withdrawn with their order. */
const withdrawnWith = (order: Found) =>
  isWithdrawn(order)
    ? Array.filter(order.services, ({ status, terminatedOn }) => status === order.status && terminatedOn === null)
    : [];

/** The domains that were never here and were withdrawn with their order. */
const domainsWith = (order: Found) =>
  isWithdrawn(order) ? Array.filter(order.domains, ({ status }) => status === order.status) : [];

/** An add-on does not come back for a service that has ended since. */
const hasHome = (order: Found, { parent }: Found["services"][number]): boolean =>
  Predicate.isNullish(parent) ||
  isOpenService(parent.status) ||
  Array.some(withdrawnWith(order), ({ id }) => id === parent.id);

/**
 * Brings back the extras of domains that come back with their order. As the
 * domains were never here, their extras ended with the order and nothing else.
 */
const extrasBack = Effect.fnUntraced(function* (domains: ReadonlyArray<DomainId>) {
  const writer = yield* Writer;
  const { domainExtras } = tables;
  const back = yield* writer
    .update(domainExtras)
    .set({ status: "pending", endsOn: null })
    .where(and(inArray(domainExtras.domainId, domains), eq(domainExtras.status, "ended")))
    .returning({ id: domainExtras.id });
  return new Set<DomainExtraId | null>(Array.map(back, Struct.get("id")));
});

/** An extra of a domain is billed again as it was ordered, with its shares of what the order had more or less. */
const extraAgain = (item: Invoices.Item): ReadonlyArray<Invoices.Line> =>
  Predicate.isNull(item.domainExtraId) || (item.kind !== "domain_extra" && item.kind !== "adjustment")
    ? []
    : [{ kind: item.kind, domainExtraId: item.domainExtraId, ...Invoices.contentOf(item) }];

/** Whether nothing is to be paid for an order any more, as its invoice was withdrawn or taken back. */
const isBillOver = ({ invoice }: Found) => invoice?.status === "cancelled" || invoice?.status === "refunded";

/** Invoices what has come back with its order, unless that was sold without an invoice or is still billed there. */
const billAgain = Effect.fnUntraced(function* (
  order: Found,
  services: ReadonlyArray<Services.Service>,
  domains: ReadonlyArray<typeof tables.domains.$inferSelect>,
) {
  const writer = yield* Writer;
  const { id, invoice } = order;
  const extras = yield* extrasBack(Array.map(domains, Struct.get("id")));
  if (Predicate.isNullish(invoice)) return;
  // An order has one invoice, which is the new one if the old one is for nothing any more.
  const isFirst = isBillOver(order);
  const old = yield* Ledger.invoiceOf(invoice.id);
  const billed = isFirst ? [] : Corrections.billedOf(old);
  const isBilled = (subject: DomainId | ServiceId) =>
    Array.some(billed, ({ domainId, serviceId }) => (serviceId ?? domainId) === subject);
  const lines = [
    ...(yield* Effect.forEach(
      Array.filter(services, ({ id: service }) => !isBilled(service)),
      FirstPayments.forService,
    )),
    ...(yield* Effect.forEach(
      Array.filter(domains, ({ id: domain }) => !isBilled(domain)),
      (domain) => FirstPayments.forDomain(domain, domain.kind === "register" ? "domain_register" : "domain_transfer"),
    )),
    ...Array.flatMap(
      Array.filter(old.items, (item) => extras.has(item.domainExtraId) && (isFirst || item.standing !== "billed")),
      extraAgain,
    ),
  ];
  if (Array.isReadonlyArrayEmpty(lines)) return;
  const { settings } = yield* Office;
  const { total } = yield* Invoices.raise({
    lines,
    due: yield* TimeToPay.forOrder(old.gateway),
    ...(isFirst ? { order: { id, isConfirmed: false } } : {}),
    announce: settings.mailFirstInvoice,
  });
  // What was only renewed with it is billed as usual, and no part of it any more.
  if (isFirst) yield* writer.update(tables.orders).set({ total }).where(eq(tables.orders.id, id));
});

/**
 * Has an order wait for staff again. What was withdrawn with it waits as well, and is invoiced again unless it is paid.
 * An order of which nothing is left to wait for, such as one that only renewed something, is over together with its invoice.
 */
export const reopen = Effect.fn("Withdrawals.reopen")(function* (id: OrderId) {
  const writer = yield* Writer;
  const { domains, services } = tables;
  const order = yield* asked(find(id));
  if (order.status === "pending") return yield* Ledger.refuse("order_is_pending");
  const returning = Array.filter(withdrawnWith(order), (service) => hasHome(order, service));
  const expected = domainsWith(order);
  const isAwaited =
    returning.length + expected.length > 0 || Array.some([...order.services, ...order.domains], isPending);
  if (isBillOver(order) && !isAwaited) return yield* Ledger.refuse("order_brings_nothing_back");
  yield* OrderStates.become(eq(tables.orders.id, id), "pending");
  // How long it waits is known again once somebody accepts it.
  if (order.withdrawal?.begins === "later") {
    yield* Acceptance.wait(
      {
        ...Struct.pick(order, ["id", "withdrawal"]),
        services: [...returning, ...Array.filter(order.services, isPending)],
        domains: [...expected, ...Array.filter(order.domains, isPending)],
      },
      { ...order.withdrawal, waited: 0 },
    );
  }
  const waiting = yield* writer
    .update(services)
    .set({ status: "pending", leftToStaffAt: null })
    .where(inArray(services.id, Array.map(returning, Struct.get("id"))))
    .returning();
  yield* Stock.take(waiting);
  const wanted = yield* writer
    .update(domains)
    .set({ status: "pending" })
    .where(inArray(domains.id, Array.map(expected, Struct.get("id"))))
    .returning();
  yield* billAgain(order, waiting, wanted);
  return yield* auditAccount({ _tag: "OrderReopened", ...reference(order) });
});

const isUnbilled = (what: Invoices.Renewable) => Effect.map(Invoices.isBilled(what), Boolean.not);

/** Deletes an order that was withdrawn, and the records of what never ran unless an invoice that counts names them. */
export const remove = Effect.fn("Withdrawals.remove")(function* (id: OrderId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { domains, orders, services } = tables;
  const order = yield* asked(find(id));
  yield* writer.delete(orders).where(eq(orders.id, id));
  const idle = Array.map(
    yield* Effect.filter(withdrawnWith(order), (service) => isUnbilled({ serviceId: service.id })),
    Struct.get("id"),
  );
  // A service stays as long as one of its add-ons does.
  const addons = yield* read.query.services.findMany({
    where: { parentId: { in: idle }, id: { notIn: idle } },
    columns: { parentId: true },
  });
  const needed = new Set(Array.map(addons, Struct.get("parentId")));
  yield* writer.delete(services).where(
    inArray(
      services.id,
      Array.filter(idle, (each) => !needed.has(each)),
    ),
  );
  const unregistered = yield* Effect.filter(domainsWith(order), (domain) => isUnbilled({ domainId: domain.id }));
  yield* writer.delete(domains).where(inArray(domains.id, Array.map(unregistered, Struct.get("id"))));
  yield* auditAccount({ _tag: "RecordDeleted", record: "order", name: order.number });
});
