/**
 * Withdrawals from contracts by private customers. The statement is written down as it was made. What has begun ends,
 * credit notes take back what was paid for the time that is left, and the money goes back the way it came.
 */
import { and, eq, getColumns, inArray, type SQL } from "drizzle-orm";
import { Array, DateTime, Effect, Match, Option, pipe, Predicate, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import {
  beginningOf,
  type ContractPart,
  type ContractPartKind,
  type ContractPartStanding,
  givenTime,
  isCharged,
  isOver,
  type MadeWithdrawal,
  type NotedParts,
  type NotedStatement,
  type OpenContract,
  type OrderWithdrawalView,
  type RefundWays,
  returnedOf,
  untilOf,
  type WithdrawalOverview,
  type WithdrawalRight,
  type WithdrawalStatement,
} from "#domain/ContractWithdrawals";
import { restOf } from "#domain/Corrections";
import type { Period } from "#domain/Cycle";
import { needOfDomainAction } from "#domain/Domains";
import { NotFound } from "#domain/Errors";
import type { DomainId, OrderId, ServiceId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import type { Purchase } from "#domain/Purchases";
import {
  type ContactPermission,
  isComingDomain,
  isLiveDomain,
  isLiveService,
  isOpenService,
  type Withdrawable,
} from "#domain/Vocabulary";
import { purchaseName } from "#localization/Purchases";

import { Actor, columns } from "./Actor.ts";
import * as Corrections from "./Corrections.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Domains from "./Domains.ts";
import * as DomainWork from "./DomainWork.ts";
import { periodOf } from "./Electronic.ts";
import * as Endings from "./Endings.ts";
import * as Invoices from "./Invoices.ts";
import { mailCustomer, mailStaff, reimburse as orderRefund } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import {
  Account,
  accountMoney,
  accountWording,
  asked,
  auditAccount,
  first,
  inquiry,
  known,
  Office,
  operation,
  withAccount,
} from "./Operation.ts";
import { reference } from "./Orders.ts";
import * as OrderStates from "./OrderStates.ts";
import * as Payments from "./Payments.ts";
import * as PayoutRequests from "./PayoutRequests.ts";
import { aboutDomain, aboutNamed } from "./Purchases.ts";
import * as Renewals from "./Renewals.ts";
import * as Services from "./Services.ts";
import * as Upgrades from "./Upgrades.ts";
import { acceptedOn, keepsSetup, unreservedIn } from "./WithdrawalRights.ts";
import * as Withdrawals from "./Withdrawals.ts";

const { contractRefunds, contractWithdrawals, domainExtras, invoiceItems, invoices, orders } = tables;

/** A line that somebody has paid for or owes, and what of it goes back or is not owed any more. */
interface Taken {
  readonly item: Invoices.Item;
  readonly isPaid: boolean;
  readonly amount: Amount.Amount;
}
type Billed = Pick<Taken, "isPaid" | "item">;

type Order = Effect.Success<ReturnType<typeof findOrder>>;
type Domain = Order["domains"][number];

/** What a part of an order is, which decides what becomes of it once its customer has withdrawn. */
type Subject =
  | { readonly _tag: "Service"; readonly service: Services.Service }
  | { readonly _tag: "Change"; readonly service: Services.Service; readonly upgrade: NonNullable<Order["upgrade"]> }
  | { readonly _tag: "Renewal"; readonly service: Services.Service; readonly line: Billed }
  | { readonly _tag: "Domain"; readonly domain: Domain }
  | { readonly _tag: "DomainRenewal" };

/** One thing in an order from which its customer can withdraw, unless something is in the way. */
interface Part {
  readonly id: DomainId | ServiceId;
  readonly kind: ContractPartKind;
  readonly what: Purchase;
  readonly standing: ContractPartStanding;
  readonly lines: ReadonlyArray<Taken>;
  readonly subject: Subject;
}

const findOrder = Effect.fnUntraced(function* (id: OrderId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  return yield* asked(
    read.query.orders.findFirst({
      where: { id, customerId: customer.id },
      with: {
        services: { where: { customerId: customer.id }, orderBy: { id: "asc" } },
        domains: { where: { customerId: customer.id }, orderBy: { id: "asc" } },
        upgrade: true,
      },
    }),
  );
});

/** The lines of invoices that are owed or paid and nobody has taken back. */
const billed = Effect.fnUntraced(function* (condition: SQL | undefined) {
  const { read } = yield* Database;
  const found = yield* read
    .select({ item: getColumns(invoiceItems), status: invoices.status })
    .from(invoiceItems)
    .innerJoin(invoices, eq(invoices.id, invoiceItems.invoiceId))
    .where(and(inArray(invoices.status, ["paid", "unpaid"]), eq(invoiceItems.standing, "billed"), condition))
    .orderBy(invoiceItems.id);
  return Array.map(found, ({ item, status }): Billed => ({ item, isPaid: status === "paid" }));
});

/**
 * What of some lines goes back to somebody who has had what they are for since a day. Nobody is asked for what is not paid
 * yet, except for what was measured.
 */
const taking =
  (use: Parameters<typeof returnedOf>[1], period: (item: Invoices.Item) => Period | null = periodOf) =>
  ({ isPaid, item }: Billed): Taken => {
    const line = { kind: item.kind, amount: restOf(item), period: period(item) };
    return { item, isPaid, amount: isPaid || item.kind === "usage" ? returnedOf(line, use) : line.amount };
  };

/** The time that a service was paid for on a line. */
const givenTo =
  ({ registeredOn }: Services.Service, right: WithdrawalRight) =>
  (item: Invoices.Item) => {
    const period = periodOf(item);
    return period === null ? null : givenTime(registeredOn, right)(period);
  };

/** Whether nobody can withdraw any more from what was carried out in full. The customer has to have asked for it to begin. */
const isLost = (withdrawable: Withdrawable, right: WithdrawalRight): boolean =>
  withdrawable === "until_done" && isCharged(right);

const standingOf = (
  withdrawable: Withdrawable,
  right: WithdrawalRight,
  { isDone, isThere }: { readonly isThere: boolean; readonly isDone: boolean },
): ContractPartStanding => {
  if (!isThere) return "ended";
  if (withdrawable === "never") return "exempt";
  return isDone && isLost(withdrawable, right) ? "done" : "open";
};

/** A service that was ordered, or an add-on. */
const servicePart = Effect.fnUntraced(function* (
  service: Services.Service,
  right: WithdrawalRight,
  day: CalendarDate.CalendarDate,
) {
  const { read } = yield* Database;
  const { begunOn, id, ordered, status } = service;
  // The database sees to it that whatever came with an order has what was ordered.
  if (ordered === null) return [];
  const lines = yield* billed(Invoices.linesFor(read, id));
  // It runs until its panel has deleted it, but its customer has withdrawn already.
  const ending = yield* read.query.cancelRequests.findFirst({
    columns: { id: true },
    where: { serviceId: id, cause: "contract_withdrawn", done: false },
  });
  return [
    {
      id,
      kind: "service",
      what: aboutNamed(service, ordered),
      standing: standingOf(ordered.withdrawable, right, {
        isThere: isOpenService(status) && ending === undefined,
        isDone: isLiveService(status),
      }),
      lines: Array.map(lines, taking({ begunOn, day, isPaidFor: isCharged(right) }, givenTo(service, right))),
      subject: { _tag: "Service", service },
    } satisfies Part,
  ];
});

/** Whether a domain is on its way here, so that only its registrar can stop it. */
const isComing = ({ orderedFrom, status }: Domain): boolean =>
  isComingDomain(status) || (status === "pending" && orderedFrom !== null);

/** Whether no registrar was told to get a domain yet, so that nothing is lost with it. */
const isUnasked = (domain: Domain): boolean => domain.status === "pending" && !isComing(domain);

/** A domain that was registered or came here. Its extras go with it. */
const domainPart = Effect.fnUntraced(function* (
  domain: Domain,
  right: WithdrawalRight,
  begunOn: CalendarDate.CalendarDate | null,
  day: CalendarDate.CalendarDate,
) {
  const { read } = yield* Database;
  const { id, status } = domain;
  const isHere = isLiveDomain(status);
  const extras = read.select({ id: domainExtras.id }).from(domainExtras).where(eq(domainExtras.domainId, id));
  const lines = [
    ...(yield* billed(eq(invoiceItems.domainId, id))),
    ...(yield* billed(inArray(invoiceItems.domainExtraId, extras))),
  ];
  return {
    id,
    kind: "domain",
    what: aboutDomain(domain),
    standing: standingOf(right.domains, right, {
      isThere: isHere || status === "pending" || isComing(domain),
      isDone: isHere,
    }),
    lines: Array.map(lines, taking({ begunOn: isHere ? begunOn : null, day, isPaidFor: isCharged(right) })),
    subject: { _tag: "Domain", domain },
  } satisfies Part;
});

/** The change of a service. What it cost for the days that are left goes back, and the service is again what it was. */
const changePart = Effect.fnUntraced(function* (
  { upgrade }: Order,
  right: WithdrawalRight,
  day: CalendarDate.CalendarDate,
) {
  if (upgrade === null) return [];
  const own = yield* billed(eq(invoiceItems.upgradeId, upgrade.id));
  // One without an invoice has cost nothing, so there is nothing to withdraw from.
  if (!Array.isReadonlyArrayNonEmpty(own)) return [];
  const service = yield* Services.serviceFrom(upgrade.serviceId);
  const product = yield* known(Services.productOf(upgrade));
  const { about, appliedOn, previousAmount, recurringAmount } = upgrade;
  const isMade = appliedOn !== null;
  // What was renewed since at the new price costs less again from then on.
  const { periodEnd } = own[0].item;
  const renewed =
    periodEnd === null || recurringAmount <= previousAmount
      ? []
      : Array.filter(
          yield* billed(and(eq(invoiceItems.serviceId, service.id), eq(invoiceItems.kind, "service"))),
          ({ isPaid, item }) => isPaid && item.periodStart !== null && item.periodStart >= periodEnd,
        );
  const take = taking({ begunOn: appliedOn, day, isPaidFor: isCharged(right) });
  return [
    {
      id: service.id,
      kind: "change",
      what: aboutNamed(service, { ...about, productId: product.id, product: product.name, quantity: upgrade.quantity }),
      standing: standingOf(product.withdrawable, right, {
        isThere: !isMade || Upgrades.isAsMade(service, upgrade),
        isDone: isMade,
      }),
      lines: [
        ...Array.map(own, take),
        ...Array.map(renewed, (line) => {
          const { amount, ...taken } = take(line);
          return { ...taken, amount: Amount.scale(amount, recurringAmount - previousAmount, recurringAmount) };
        }),
      ],
      subject: { _tag: "Change", service, upgrade },
    } satisfies Part,
  ];
});

/** What an order renews that was there before. A registry renews a domain as soon as that is paid. */
const renewalParts = Effect.fnUntraced(function* (
  { domains, invoiceId, services }: Order,
  right: WithdrawalRight,
  day: CalendarDate.CalendarDate,
) {
  if (invoiceId === null) return [];
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const isNew = (id: DomainId | ServiceId) => Array.some([...services, ...domains], (one) => one.id === id);
  const parts = yield* Effect.forEach(
    yield* billed(eq(invoiceItems.invoiceId, invoiceId)),
    Effect.fnUntraced(function* (line) {
      const { about, domainId, kind, periodStart, serviceId } = line.item;
      if (kind === "domain_renew" && domainId !== null && !isNew(domainId)) {
        const domain = yield* read.query.domains.findFirst({ where: { id: domainId, customerId: customer.id } });
        if (domain === undefined) return [];
        return [
          {
            id: domainId,
            kind: "domain_renewal",
            what: aboutDomain(domain),
            standing: line.isPaid ? "done" : "open",
            lines: [{ ...line, amount: restOf(line.item) }],
            subject: { _tag: "DomainRenewal" },
          } satisfies Part,
        ];
      }
      if (kind !== "service" || serviceId === null || about === null || isNew(serviceId)) return [];
      const service = yield* read.query.services.findFirst({ where: { id: serviceId, customerId: customer.id } });
      if (service === undefined) return [];
      return [
        {
          id: serviceId,
          kind: "renewal",
          what: aboutNamed(service, about),
          standing: isLiveService(service.status) ? "open" : "ended",
          lines: [taking({ begunOn: periodStart, day, isPaidFor: isCharged(right) })(line)],
          subject: { _tag: "Renewal", service, line },
        } satisfies Part,
      ];
    }),
  );
  return Array.flatten(parts);
});

/** An order with the right that came with it, and everything in it as it stands for somebody who withdraws on a day. */
const contractOf = Effect.fnUntraced(function* (id: OrderId, day: CalendarDate.CalendarDate) {
  const { settings, today } = yield* Office;
  const { customer } = yield* Account;
  const order = yield* findOrder(id);
  const { withdrawal: right } = order;
  if (right === null) return yield* new NotFound();
  const begunOn = acceptedOn(order.acceptedAt, settings);
  // Wherever its customer is, their day may last longer than that of the operator.
  const theirs = customer.timeZone === null ? today : CalendarDate.min(today, yield* dayIn(customer.timeZone));
  const parts: ReadonlyArray<Part> = [
    ...Array.flatten(yield* Effect.forEach(order.services, (service) => servicePart(service, right, day))),
    ...(yield* Effect.forEach(order.domains, (domain) => domainPart(domain, right, begunOn, day))),
    ...(yield* changePart(order, right, day)),
    ...(yield* renewalParts(order, right, day)),
  ];
  const isGone = order.status === "cancelled" || order.status === "fraud";
  return {
    order,
    right,
    until: untilOf(right, begunOn),
    beginsOn: beginningOf(right, begunOn),
    isOver: isGone || isOver(right, begunOn, theirs),
    parts: isGone ? Array.map(parts, (part): Part => ({ ...part, standing: "ended" })) : parts,
  };
});
type Contract = Effect.Success<ReturnType<typeof contractOf>>;

const dayIn = Effect.fnUntraced(function* (timeZone: string) {
  const { now, today } = yield* Office;
  return Option.match(DateTime.zoneFromString(timeZone), {
    onNone: () => today,
    onSome: (zone) => CalendarDate.ofInstant(DateTime.setZone(now, zone)),
  });
});

const isOpen = ({ standing }: Pick<Part, "standing">): boolean => standing === "open";

/** The add-ons that end with a service, wherever they were ordered. What of them was carried out in full stays paid. */
const addonsWith = Effect.fnUntraced(function* (
  { parts, right }: Pick<Contract, "parts" | "right">,
  chosen: ReadonlyArray<Part>,
  day: CalendarDate.CalendarDate,
) {
  const { read } = yield* Database;
  const found = yield* Effect.forEach(chosen, ({ subject }) =>
    subject._tag === "Service" && subject.service.parentId === null
      ? Services.addonsOf(subject.service.id)
      : Effect.succeed([]),
  );
  const others = yield* Effect.forEach(
    Array.filter(Array.flatten(found), ({ id }) => !Array.some(chosen, (part) => part.id === id)),
    Effect.fnUntraced(function* (addon) {
      const here = Array.findFirst(parts, ({ id }) => id === addon.id);
      if (Option.isSome(here)) return [here.value];
      const { orderId } = addon;
      const order =
        orderId === null
          ? undefined
          : yield* read.query.orders.findFirst({ where: { id: orderId }, columns: { withdrawal: true } });
      // One without a right of its own is paid for by its days like the service that it is for.
      return yield* servicePart(addon, order?.withdrawal ?? { ...right, begins: "asked" }, day);
    }),
  );
  return Array.flatten(others);
});

/** What goes back of the lines of some parts. What nobody can withdraw from any more stays as it is. */
const takenFrom = (parts: ReadonlyArray<Part>): ReadonlyArray<Taken> =>
  Array.flatMap(parts, (part) =>
    isOpen(part) ? part.lines : Array.map(part.lines, (line) => ({ ...line, amount: Amount.zero })),
  );

/** Some lines, by their invoices. */
const byInvoice = (taken: ReadonlyArray<Taken>) =>
  Effect.forEach(
    Array.dedupe(Array.map(taken, ({ item }) => item.invoiceId)),
    Effect.fnUntraced(function* (id) {
      const { read } = yield* Database;
      const invoice = yield* known(read.query.invoices.findFirst({ where: { id }, with: Ledger.withLines }));
      return { invoice, lines: Array.filter(taken, ({ item }) => item.invoiceId === id) };
    }),
  );
type Affected = Effect.Success<ReturnType<typeof byInvoice>>[number];

/** The lines of which nothing is left, also those that cost nothing. */
const wholeIn = (lines: ReadonlyArray<Taken>) =>
  Array.flatMap(lines, ({ amount, item }) => (amount === restOf(item) ? [item] : []));

/** What an invoice holds beyond its price once some lines are taken back. What was not paid of them pays for that first. */
const surplusOf = ({ invoice, lines }: Affected): Amount.Amount => {
  const isWhole = invoice.status === "unpaid" && Invoices.isOnlyFor(invoice, wholeIn(lines));
  const worth = isWhole ? invoice.payable : Corrections.worthOf(invoice, lines).total;
  return Amount.max(Amount.zero, Amount.subtract(worth, Ledger.balanceOf(invoice)));
};

/**
 * What somebody needs beside `orders` to withdraw from a part: the same as to end or to change it in the usual way. What
 * does not run yet, and time that has not begun, is nothing but an order.
 */
const needOf = Effect.fnUntraced(function* ({ subject }: Part) {
  const { today } = yield* Office;
  return Match.valueTags(subject, {
    Service: ({ service }) => (isLiveService(service.status) ? ("services.change" as const) : null),
    Change: ({ upgrade }) => (upgrade.appliedOn === null ? null : ("services.change" as const)),
    Renewal: ({ line }) => (hasBegun(line, today) ? ("services.change" as const) : null),
    Domain: ({ domain }) => (isUnasked(domain) ? null : needOfDomainAction("removal")),
    DomainRenewal: () => null,
  });
});

/** What stays paid of a line. */
const keptFrom = ({ amount, item, isPaid }: Taken): Taken => ({
  item,
  isPaid,
  amount: Amount.subtract(restOf(item), amount),
});

/** A part with what was paid for it on invoices that are paid in full, all with taxes. */
const partView = Effect.fnUntraced(function* (part: Part) {
  const sums = Array.map(
    yield* byInvoice(Array.filter(takenFrom([part]), Struct.get("isPaid"))),
    ({ invoice, lines }) => ({
      refund: Corrections.worthOf(invoice, lines).total,
      setup: Corrections.worthOf(
        invoice,
        Array.map(
          Array.filter(lines, ({ item }) => item.kind === "setup"),
          keptFrom,
        ),
      ).total,
      paid: Corrections.worthOf(
        invoice,
        Array.map(lines, ({ item }) => ({ item, amount: restOf(item) })),
      ).total,
    }),
  );
  const refund = Amount.sumAll(Array.map(sums, Struct.get("refund")));
  const setup = Amount.sumAll(Array.map(sums, Struct.get("setup")));
  const paid = Amount.sumAll(Array.map(sums, Struct.get("paid")));
  return {
    ...Struct.pick(part, ["id", "kind", "what", "standing"]),
    paid: yield* accountMoney(paid),
    setup: yield* accountMoney(setup),
    used: yield* accountMoney(Amount.subtract(Amount.subtract(paid, refund), setup)),
    refund: yield* accountMoney(refund),
    needs: yield* needOf(part),
  } satisfies ContractPart;
});

/** How the money for some lines would go back. */
const waysOf = Effect.fnUntraced(function* (taken: ReadonlyArray<Taken>) {
  const all = yield* Effect.forEach(
    yield* byInvoice(taken),
    Effect.fnUntraced(function* (affected) {
      const total = surplusOf(affected);
      const { provider, transfer } = yield* Payments.waysBack(affected.invoice, total);
      return { total, provider: Amount.sumAll(Array.map(provider, Struct.get("amount"))), transfer };
    }),
  );
  const sum = (part: "provider" | "total" | "transfer") => Amount.sumAll(Array.map(all, Struct.get(part)));
  const [total, provider, transfer] = [sum("total"), sum("provider"), sum("transfer")];
  return {
    total: yield* accountMoney(total),
    provider: yield* accountMoney(provider),
    transfer: yield* accountMoney(transfer),
    credit: yield* accountMoney(Amount.subtract(Amount.subtract(total, provider), transfer)),
  } satisfies RefundWays;
});

const madeView = Effect.fnUntraced(function* ({
  createdAt,
  id,
  order,
  refund,
  said,
  transfer,
}: Pick<typeof contractWithdrawals.$inferSelect, "createdAt" | "id" | "refund" | "said" | "transfer"> & {
  readonly order: MadeWithdrawal["about"];
}) {
  return {
    id,
    about: order,
    ...Struct.pick(said, ["order", "parts"]),
    madeAt: createdAt,
    refund: yield* accountMoney(refund),
    transfer: yield* accountMoney(transfer),
  } satisfies MadeWithdrawal;
});

const withOrder = { order: { columns: { id: true, number: true } } } as const;

const entered = Effect.fnUntraced(function* (id: typeof contractWithdrawals.$inferSelect.id) {
  const writer = yield* Writer;
  return yield* madeView(yield* known(writer.query.contractWithdrawals.findFirst({ where: { id }, with: withOrder })));
});

/** The statements that were made about the orders of the account, or about one, the latest first. */
const madeFor = Effect.fnUntraced(function* (orderId?: OrderId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read.query.contractWithdrawals.findMany({
    where: { customerId: customer.id, ...(orderId === undefined ? {} : { orderId }) },
    with: withOrder,
    orderBy: { id: "desc" },
  });
  return yield* Effect.forEach(found, madeView);
});

/** What an order says to somebody who wants to withdraw, or to staff who write that down. */
export const view = Effect.fn("ContractWithdrawals.view")(function* (
  id: OrderId,
  { informedOn, parts: wanted }: NotedParts,
) {
  const { today } = yield* Office;
  const { customer } = yield* Account;
  const day = informedOn ?? today;
  const contract = yield* contractOf(id, day);
  const { order, parts, right, until } = contract;
  const chosen = Array.filter(
    parts,
    (part) => isOpen(part) && (wanted === undefined || Array.contains(wanted, part.id)),
  );
  return {
    order: Struct.pick(order, ["id", "number"]),
    placedOn: order.placedOn,
    until,
    isOver: contract.isOver,
    begins: right.begins,
    parts: yield* Effect.forEach(parts, partView),
    refund: yield* waysOf(takenFrom([...chosen, ...(yield* addonsWith(contract, chosen, day))])),
    name: customer.name,
    email: customer.email,
    made: yield* madeFor(id),
  } satisfies OrderWithdrawalView;
});

/**
 * Takes some lines back, with credit notes where there is an invoice. What was paid for them becomes credit for the moment
 * in which nobody has paid it back yet.
 */
const giveBack = Effect.fnUntraced(function* (order: Order, taken: ReadonlyArray<Taken>) {
  const { messages } = yield* accountWording;
  const reason = messages.invoice.contractWithdrawn;
  const made = yield* Effect.forEach(
    yield* byInvoice(taken),
    Effect.fnUntraced(function* ({ invoice, lines }) {
      const back = Array.filter(lines, ({ amount }) => amount !== 0);
      if (invoice.status === "unpaid") yield* Invoices.unbill(wholeIn(lines), reason);
      else if (Corrections.worthOf(invoice, back).total > 0) {
        yield* Invoices.announce("CreditNoteIssued", yield* Corrections.credit(invoice, back, reason, "withdrawn"));
        yield* Ledger.giveBack(yield* Ledger.again(invoice), order.number);
      }
      const amount = Amount.subtract(Ledger.heldBy(invoice), Ledger.heldBy(yield* Ledger.again(invoice)));
      return amount === 0 ? [] : [{ invoiceId: invoice.id, amount, ...(yield* Payments.waysBack(invoice, amount)) }];
    }),
  );
  return Array.flatten(made);
});

/** Whether time that was renewed runs already. Whoever withdraws from it then does not want the service to go on. */
const hasBegun = ({ isPaid, item: { periodStart } }: Billed, today: CalendarDate.CalendarDate): boolean =>
  isPaid && periodStart !== null && periodStart < today;

/** What becomes of the parts from which a customer has withdrawn. */
const finish = Effect.fnUntraced(function* (chosen: ReadonlyArray<Part>) {
  const { today } = yield* Office;
  const pending = Array.flatMap(chosen, ({ subject }) =>
    subject._tag === "Service" && subject.service.status === "pending" ? [subject.service.id] : [],
  );
  yield* Withdrawals.dropServices(pending, "cancelled");
  yield* Effect.forEach(
    chosen,
    ({ subject }) =>
      Match.valueTags(subject, {
        Service: ({ service }) => (isLiveService(service.status) ? Endings.withdrawn(service.id) : Effect.void),
        Change: ({ service, upgrade }) =>
          upgrade.appliedOn === null
            ? Effect.void
            : Effect.andThen(Services.unbill([service]), Upgrades.takeBack(service, upgrade)),
        Renewal: ({ line: { isPaid, item }, service }) => {
          if (!isPaid) return Renewals.resume([item]);
          if (hasBegun({ isPaid, item }, today)) return Endings.withdrawn(service.id);
          return Effect.andThen(Services.retract(service.id, [item]), Renewals.resume([item]));
        },
        Domain: ({ domain }) =>
          isUnasked(domain)
            ? Withdrawals.dropDomains([domain.id], "cancelled")
            : Effect.gen(function* () {
                yield* Domains.ended(yield* Domains.domainFrom(domain.id), "cancelled");
                // Only somebody who knows the rules of its registry can give it back there.
                yield* DomainWork.leave(domain, "giveBack");
              }),
        DomainRenewal: () => Effect.void,
      }),
    { discard: true },
  );
  // A renewal that nobody has paid is billed as usual again.
  yield* Renewals.resume(
    Array.flatMap(chosen, ({ lines, subject }) =>
      subject._tag === "DomainRenewal" ? Array.map(lines, Struct.get("item")) : [],
    ),
  );
});

/** Withdraws from a contract for its customer, and writes down with what. */
const settle = Effect.fnUntraced(function* (contract: Contract, { informedOn, parts: wanted }: NotedStatement) {
  const writer = yield* Writer;
  const actor = yield* Actor;
  const { customer } = yield* Account;
  const { now: createdAt } = yield* Office;
  const wording = yield* accountWording;
  const { order, parts } = contract;
  const chosen = yield* Effect.forEach(wanted, (id) =>
    asked(Effect.succeed(Option.getOrUndefined(Array.findFirst(parts, (part) => part.id === id)))),
  );
  if (!Array.every(chosen, isOpen)) return yield* Ledger.refuse("contract_part_not_open");
  const all = [...chosen, ...(yield* addonsWith(contract, chosen, informedOn))];
  const back = yield* giveBack(order, takenFrom(all));
  yield* finish(chosen);
  const refund = Amount.sumAll(Array.map(back, Struct.get("amount")));
  const { id } = yield* known(
    first(
      writer
        .insert(contractWithdrawals)
        .values({
          customerId: customer.id,
          orderId: order.id,
          said: {
            order: order.number,
            parts: Array.map(all, ({ what }) => purchaseName(wording, what)),
            name: customer.name,
            email: customer.email,
          },
          informedOn,
          createdAt,
          refund,
          transfer: Amount.sumAll(Array.map(back, Struct.get("transfer"))),
          madeBy: columns(actor).actor,
        })
        .returning({ id: contractWithdrawals.id }),
    ),
  );
  yield* Effect.forEach(
    Array.flatMap(back, ({ invoiceId, provider }) => Array.map(provider, (part) => ({ ...part, invoiceId }))),
    Effect.fnUntraced(function* ({ amount, invoiceId, payment: paymentId }) {
      const made = yield* known(
        first(
          writer
            .insert(contractRefunds)
            .values({ withdrawalId: id, paymentId, invoiceId, amount })
            .returning({ id: contractRefunds.id }),
        ),
      );
      yield* orderRefund(made.id, invoiceId);
    }),
    { discard: true },
  );
  const isGone = Array.every(parts, (part) => part.standing === "ended" || Array.contains(wanted, part.id));
  if (isGone) yield* OrderStates.become(eq(orders.id, order.id), "cancelled");
  yield* mailCustomer(customer.id, { _tag: "ContractWithdrawn", withdrawalId: id });
  yield* mailStaff({ _tag: "StaffContractWithdrawn", withdrawalId: id });
  yield* auditAccount({ _tag: "ContractWithdrawn", ...reference(order), amount: yield* accountMoney(refund) });
  return id;
});

/** Withdraws from a contract as its customer says it here, as long as they can, and may do what comes of it. */
export const withdraw = Effect.fn("ContractWithdrawals.withdraw")(function* <E, R>(
  id: OrderId,
  statement: WithdrawalStatement,
  may: (need: ContactPermission) => Effect.Effect<void, E, R>,
) {
  const { today: informedOn } = yield* Office;
  const contract = yield* contractOf(id, informedOn);
  if (contract.isOver) return yield* Ledger.refuse("withdrawal_over");
  const meant = Array.filter(contract.parts, (part) => Array.contains(statement.parts, part.id));
  const needs = Array.filter(yield* Effect.forEach(meant, needOf), Predicate.isNotNull);
  yield* Effect.forEach(Array.dedupe(needs), may, { discard: true });
  return yield* entered(yield* settle(contract, { ...statement, informedOn }));
});

/**
 * Writes down a withdrawal that reached staff in another way. They decide whether it came in time, as what counts is when
 * it was sent, and whether the time had begun at all.
 */
export const note = Effect.fn("ContractWithdrawals.note")(function* (id: OrderId, statement: NotedStatement) {
  const { today } = yield* Office;
  const { informedOn } = statement;
  const contract = yield* contractOf(id, informedOn);
  if (informedOn > today || informedOn < contract.order.placedOn) return yield* Ledger.refuse("withdrawal_day");
  return yield* entered(yield* settle(contract, statement));
});

const openContract = ({ beginsOn, order, parts, right, until }: Contract): ReadonlyArray<OpenContract> => {
  const open = Array.filter(parts, isOpen);
  return Array.isReadonlyArrayEmpty(open)
    ? []
    : [
        {
          order: Struct.pick(order, ["id", "number"]),
          placedOn: order.placedOn,
          until,
          begins: right.begins,
          beginsOn,
          unreserved: right.begins === "later" ? unreservedIn(order.domains) : [],
          parts: Array.map(open, Struct.pick(["id", "kind", "what"])),
          keepsSetup: keepsSetup(
            Array.map(open, ({ lines }) => ({
              withdrawable: "throughout",
              lines: Array.map(lines, Struct.get("item")),
            })),
          ),
        },
      ];
};

/** What the customer can withdraw from today, and what they have withdrawn from. */
export const overview = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const found = yield* read.query.orders.findMany({
    where: { customerId: customer.id, withdrawal: { isNotNull: true }, status: { in: ["pending", "active"] } },
    columns: { id: true, acceptedAt: true, withdrawal: true },
    orderBy: { id: "desc" },
  });
  const { settings } = yield* Office;
  const running = Array.filter(
    found,
    ({ acceptedAt, withdrawal }) =>
      // A day more, as that of the customer may last longer. The contract itself knows it to the day.
      withdrawal !== null && !isOver(withdrawal, acceptedOn(acceptedAt, settings), CalendarDate.addDays(today, -1)),
  );
  const contracts = yield* Effect.forEach(running, ({ id }) => contractOf(id, today));
  return {
    open: pipe(contracts, Array.filter(Predicate.not(Struct.get("isOver"))), Array.flatMap(openContract)),
    made: yield* madeFor(),
    toBank: yield* accountMoney(yield* PayoutRequests.withdrawn),
  } satisfies WithdrawalOverview;
}).pipe(Effect.withSpan("ContractWithdrawals.overview"));

/**
 * Pays back through its provider what was paid with it. The provider is asked once: if less is left of the payment than
 * there was when that was tried before, it has happened.
 */
export const reimburse = Effect.fn("ContractWithdrawals.reimburse")(function* ({
  refundId: id,
}: Pick<Extract<Job, { readonly _tag: "Reimburse" }>, "refundId">) {
  const found = yield* inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      return yield* asked(
        read.query.contractRefunds.findFirst({
          where: { id },
          with: { withdrawal: { columns: { customerId: true } } },
        }),
      );
    }),
  );
  const { amount, doneAt, invoiceId, leftBefore, paymentId, withdrawal } = found;
  if (doneAt !== null) return;
  const { credit, left } = yield* operation(
    withAccount(withdrawal.customerId)(
      Effect.all({
        credit: Ledger.creditNow,
        left: Effect.map(Ledger.movementOf(paymentId), (payment) => Ledger.leftOf(payment).total),
      }),
    ),
  );
  const keep = (values: Partial<typeof contractRefunds.$inferInsert>) =>
    operation(Writer.use((writer) => writer.update(contractRefunds).set(values).where(eq(contractRefunds.id, id))));
  const isBooked = leftBefore !== null && left <= Amount.subtract(leftBefore, amount);
  // What the customer has paid for something else with meanwhile is not there any more.
  const rest = Amount.min(amount, credit);
  if (!isBooked && rest > 0) {
    yield* keep({ leftBefore: left, amount: rest });
    yield* Payments.refund(paymentId, { amount: rest, way: { _tag: "Gateway" }, invoiceId, reason: "", notify: true });
  }
  yield* keep({ doneAt: yield* DateTime.now });
});
