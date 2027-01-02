/** What an account pays for again and again: when it is due next, by what it is paid, and what a year of it costs. */
import { Array, Effect, Function, Number, Option, Order, pipe, Predicate, Record, Result, Struct } from "effect";

import { type CustomerSession, mayAccess } from "#domain/Access";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import * as Cycle from "#domain/Cycle";
import { due } from "#domain/Discount";
import type { DomainView } from "#domain/Domains";
import type { DomainId, ServiceId } from "#domain/Ids";
import { type Money, perhaps, sumOf } from "#domain/Money";
import { firstCharge } from "#domain/Pursuit";
import { type Installment, type Outlook, type OutlookEntry, type OutlookFilter, Renewing } from "#domain/Renewals";
import type { Cell } from "#domain/Reports";
import * as Tax from "#domain/Tax";
import { BilledServiceStatus, type ContactPermission, LiveDomainStatus } from "#domain/Vocabulary";

import * as Billables from "./Billables.ts";
import * as Corrections from "./Corrections.ts";
import { Database } from "./database/Database.ts";
import { given } from "./database/Search.ts";
import { termPrice, withIncluded } from "./IncludedDomains.ts";
import * as Invoices from "./Invoices.ts";
import { Account, accountMoney, expectedOf, Office } from "./Operation.ts";
import * as OwnFiles from "./OwnFiles.ts";
import * as Payments from "./Payments.ts";
import { lastStart, withPlanned } from "./PlannedPrices.ts";
import * as Pricing from "./Pricing.ts";
import * as Reach from "./Reach.ts";
import { invoiceName, ofProduct, serviceName } from "./Reference.ts";
import * as Renewals from "./Renewals.ts";
import * as Services from "./Services.ts";
import * as Taxes from "./Taxes.ts";
import * as Upgrades from "./Upgrades.ts";
import * as Ways from "./Ways.ts";

/** What waits for its payment for something that is renewed. */
interface Owed {
  readonly amount: Money;
  readonly invoice: Parameters<typeof invoiceName>[0] & Parameters<typeof Invoices.nextCharge>[0] & Payments.Wish;
}

/** What is due for the services and domains of the account with its taxes, as far as it is invoiced already. */
const owed = Effect.gen(function* () {
  const { read } = yield* Database;
  const { currency: own, customer } = yield* Account;
  const currency = Struct.pick(own, ["code", "decimals"]);
  const found = yield* read.query.invoices.findMany({
    where: { customerId: customer.id, status: "unpaid" },
    with: {
      items: {
        where: { standing: "billed" },
        with: { domainExtra: { columns: { domainId: true, extra: true } } },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { id: "asc" },
  });
  return Array.flatMap(found, (invoice) => {
    const policy = Corrections.policyOf(invoice);
    const lines = Array.map(invoice.items, (item) => Tax.partOf(item, Amount.subtract(item.amount, item.credited)));
    return Array.map(
      Array.zip(lines, Tax.dueByLine(policy, lines)),
      ([{ domainExtra, domainId, kind, moves, periodStart, serviceId }, amount]) => ({
        about: serviceId ?? domainId ?? domainExtra?.domainId,
        extra: domainExtra?.extra ?? null,
        /** Whether it is for what somebody has from a day on that is not paid for yet, and not for something beside that. */
        renews: (nextDue: CalendarDate.CalendarDate | null) =>
          kind === "domain_late" || (!moves && periodStart !== null && nextDue !== null && periodStart >= nextDue),
        amount: { amount, currency },
        invoice,
      }),
    );
  });
});
type Line = Effect.Success<typeof owed>[number];

/** Puts together what stands on the same invoice. */
const byInvoice = (lines: ReadonlyArray<Line>): ReadonlyArray<Owed> =>
  Array.map(Record.values(Array.groupBy(lines, ({ invoice }) => invoice.id)), (same) => ({
    invoice: same[0].invoice,
    amount: sumOf(same[0].amount.currency, Array.map(same, Struct.get("amount"))),
  }));

/** What is known of something before it stands in the list. */
interface Known {
  readonly what: OutlookEntry["what"];
  readonly day: CalendarDate.CalendarDate;
  readonly isAutomatic: boolean;
  readonly isChangeable: boolean;
  readonly isAhead: boolean;
  readonly wish: Payments.Wish;
  readonly owed: ReadonlyArray<Owed>;
  /** What will be invoiced for it, when that happens, and when it is due. */
  readonly coming: ReadonlyArray<{
    readonly invoicedOn: CalendarDate.CalendarDate;
    readonly day: CalendarDate.CalendarDate;
    readonly amount: Money;
  }>;
  /** What the period costs that would come next, with its taxes. */
  readonly next: ReturnType<typeof Tax.estimate>;
}

const byDay = Order.mapInput(Order.String, ({ day }: { readonly day: CalendarDate.CalendarDate }) => day);

type Due = Pick<Known["coming"][number], "amount" | "day">;

/** Puts together what is due on the same day. */
const dueOnDays = (all: ReadonlyArray<Due>): ReadonlyArray<Due> =>
  Array.map(Record.values(Array.groupBy(Array.sort(all, byDay), Struct.get("day"))), (same) => ({
    day: same[0].day,
    amount: sumOf(same[0].amount.currency, Array.map(same, Struct.get("amount"))),
  }));

const installment = ({ amount: price, day }: Due): Installment => ({ day, price });

/** What is charged for something next: the invoice that waits for its payment, or the one that comes. */
const chargeOf = Effect.gen(function* () {
  const office = yield* Office;
  const { customer } = yield* Account;
  return ({ coming, owed: [waiting] }: Known): Due | null => {
    if (waiting !== undefined) {
      const day = Invoices.nextCharge(waiting.invoice, office);
      return day === null ? null : { day, amount: waiting.amount };
    }
    const [first] = Array.sort(coming, byDay);
    if (first === undefined) return null;
    return {
      day: firstCharge({ dueOn: first.day, issuedOn: first.invoicedOn }, office.settings, customer),
      amount: sumOf(
        first.amount.currency,
        Array.map(
          Array.filter(coming, ({ day }) => day === first.day),
          Struct.get("amount"),
        ),
      ),
    };
  };
});

/** The invoice that waits for something, and what is charged for it. Only whoever sees the invoices is told of them. */
const billingFor = Effect.fnUntraced(function* (session: CustomerSession) {
  type Billing = Pick<OutlookEntry, "invoice" | "method"> & { readonly charge: Due | null };
  if (!mayAccess(session, "billing")) return (): Billing => ({ method: null, charge: null, invoice: null });
  const chargedFor = yield* Payments.charged;
  const nextCharge = yield* chargeOf;
  return (known: Known, { amount }: Money): Billing => {
    const {
      isAutomatic,
      owed: [waiting],
      what,
      wish,
    } = known;
    const [method = null] = isAutomatic ? chargedFor(waiting?.invoice ?? wish, amount, what.id) : [];
    return {
      method,
      charge: method === null ? null : nextCharge(known),
      invoice: waiting === undefined ? null : invoiceName(waiting.invoice),
    };
  };
});

const entryOf = Effect.fnUntraced(function* (known: Known, billing: Effect.Success<ReturnType<typeof billingFor>>) {
  const { coming, day, isAhead, isAutomatic, isChangeable, next, owed: open, what } = known;
  const [waiting] = open;
  const price = waiting?.amount ?? perhaps(next.isEstimate, yield* accountMoney(next.total));
  const { charge, invoice, method } = billing(known, price);
  const payments = dueOnDays([
    ...Array.map(open, ({ amount: rest, invoice: { dueOn } }) => ({ day: dueOn, amount: rest })),
    ...coming,
  ]);
  return {
    what,
    day,
    price,
    isAutomatic,
    isChangeable,
    method,
    charge: charge === null ? null : installment(charge),
    invoice,
    isAhead,
    payments: Array.map(payments, installment),
  } satisfies OutlookEntry;
});

/** The last day that the outlook reaches: the end of the eleventh month from now. */
const reached = Effect.map(Office, ({ today }) => CalendarDate.addDays(CalendarDate.addMonths(today, 12, 1), -1));

/** What is billed again: one service with its add-ons, or all of them. */
const findServices = Effect.fnUntraced(function* (id?: ServiceId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const isReached = yield* Reach.ofServices;
  const request = { where: { done: false }, columns: { cause: true, endsOn: true } } as const;
  const isLeaving = { cancelRequests: { done: false, endsOn: { lte: today } } } as const;
  return yield* read.query.services.findMany({
    where: {
      customerId: customer.id,
      RAW: (service) => given(isReached(service)),
      status: { in: [...BilledServiceStatus.literals] },
      ...(id === undefined ? {} : { OR: [{ id }, { parentId: id }] }),
      // What ends today is not due any more.
      NOT: { OR: [isLeaving, { parent: isLeaving }] },
    },
    with: {
      product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } },
      cancelRequests: request,
      parent: { columns: { id: true, billingPausedOn: true }, with: { cancelRequests: request } },
    },
    orderBy: { id: "asc" },
  });
});
type Service = Upgrades.Renewed<Effect.Success<ReturnType<typeof findServices>>[number]>;

type Ending = Pick<Service, "cancelRequests" | "nextDue" | "parent">;

/** Whether the end that was asked for comes before anything would be due again. */
const endsItself = ({ cancelRequests, nextDue }: Pick<Ending, "cancelRequests" | "nextDue">) =>
  Array.some(cancelRequests, ({ endsOn }) => nextDue === null || endsOn <= nextDue);

/** The same with the end of the service that it is an add-on for, which it does not outlive. */
const isEnding = ({ cancelRequests, nextDue, parent }: Ending) =>
  endsItself({ cancelRequests: [...cancelRequests, ...(parent?.cancelRequests ?? [])], nextDue });

/** Whether its time stands still, or that of the service that it is an add-on for. */
const isPaused = ({ billingPausedOn, parent }: Service): boolean =>
  billingPausedOn !== null || (parent !== null && parent.billingPausedOn !== null);

/** Whether an add-on is paid for together with its service, and goes on as long as that does. */
const isWith = (addon: Service, service: Service): boolean =>
  addon.parentId === service.id &&
  addon.cycle === service.cycle &&
  addon.nextDue === service.nextDue &&
  !endsItself(addon);

/** What will be on an invoice, when that is issued, and when it is due. */
interface Coming {
  readonly invoicedOn: CalendarDate.CalendarDate;
  readonly day: CalendarDate.CalendarDate;
  readonly line: Tax.Line;
}

/** Taxes together what is due on the same day. */
const taxed = ({ taxes }: Pricing.Buyer, all: ReadonlyArray<Coming>) =>
  Effect.forEach(Record.values(Array.groupBy(all, Struct.get("day"))), (same) =>
    Effect.map(expectedOf(taxes, Array.map(same, Struct.get("line"))), (amount) => ({
      ...Struct.pick(same[0], ["invoicedOn", "day"]),
      amount,
    })),
  );

/** What a service costs from the day on up to which it is paid for. Nothing if it is never due again. */
const priced = Effect.fnUntraced(function* (service: Service, buyer: Pricing.Buyer, goesOn: boolean) {
  const { nextDue: day } = service;
  const of = yield* Renewals.repeated(service);
  if (Option.isNone(of) || Predicate.isNull(day)) return Option.none();
  const { kind, next, start } = of.value;
  const invoicedOn = yield* Renewals.invoicedOn;
  const periods = (
    from: CalendarDate.CalendarDate,
    last: CalendarDate.CalendarDate,
    endsOn: CalendarDate.CalendarDate | null,
  ) =>
    Renewals.pricedPeriods(
      service,
      buyer,
      Renewals.periodsUntil(lastStart([service.completesOn, endsOn], last), from, next),
      endsOn,
    );
  // An end that was asked for can be taken back, so what the next period would cost is told until it comes.
  const [first] = yield* periods(day, day, yield* Services.agreedEndOf(service));
  if (first === undefined) return Option.none();
  const isComing = goesOn && Predicate.isNotNull(start);
  const coming = isComing ? yield* periods(start, yield* reached, yield* Services.lastDayOf(service)) : [];
  return Option.some({
    day,
    next: first.line,
    coming: Array.map(coming, ({ line }): Coming => ({
      invoicedOn: invoicedOn(kind, line.period.start),
      day: line.period.start,
      line,
    })),
  });
});

const services = Effect.fnUntraced(function* (lines: ReadonlyArray<Line>, buyer: Pricing.Buyer, only?: ServiceId) {
  const { settings } = yield* Office;
  const waysOf = yield* Ways.ofProducts;
  const all = Array.filter(yield* Upgrades.asRenewed(yield* findServices(only)), (service) => !isPaused(service));
  const [addons, mains] = Array.partition(all, (service) =>
    Array.some(all, (other) => isWith(service, other)) ? Result.succeed(service) : Result.fail(service),
  );
  return yield* Effect.forEach(
    mains,
    Effect.fnUntraced(function* (service) {
      const { cycle, nextDue, parent, quantity } = service;
      const together = [service, ...Array.filter(addons, (addon) => isWith(addon, service))];
      const isAutomatic = !isEnding(service);
      const parts = Array.getSomes(yield* Effect.forEach(together, (each) => priced(each, buyer, isAutomatic)));
      const [first] = parts;
      if (first === undefined || !Cycle.isRecurring(cycle)) return [];
      const isAhead = yield* Renewals.ahead(service, buyer).pipe(
        Effect.as(true),
        Effect.catchTag("Refused", () => Effect.succeed(false)),
      );
      return [
        {
          what: {
            _tag: "Service",
            ...serviceName(service),
            quantity,
            cycle,
            addons: Array.map(Array.drop(together, 1), (addon) => ({
              ...serviceName(addon),
              quantity: addon.quantity,
            })),
          },
          day: first.day,
          isAutomatic,
          // What staff have decided, its customer cannot take back.
          isChangeable:
            settings.cancellation &&
            // The end of its service is not taken back here.
            (parent === null || !endsItself({ ...parent, nextDue })) &&
            Array.every(service.cancelRequests, ({ cause }) => cause === "wish"),
          isAhead,
          wish: {
            ...service,
            ways: Option.getOrElse(Ways.together(Array.map(together, ({ productId }) => waysOf(productId))), () => []),
          },
          owed: byInvoice(
            Array.filter(
              lines,
              ({ about, renews }) => renews(nextDue) && Array.some(together, ({ id }) => id === about),
            ),
          ),
          coming: yield* taxed(buyer, Array.flatMap(parts, Struct.get("coming"))),
          next: Tax.estimate(buyer.taxes, Array.map(parts, Struct.get("next"))),
        } satisfies Known,
      ];
    }),
  );
});

const domains = Effect.fnUntraced(function* (lines: ReadonlyArray<Line>, buyer: Pricing.Buyer, only?: DomainId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const office = yield* Office;
  const { settings } = office;
  const isReached = yield* Reach.ofDomains;
  const all = yield* read.query.domains.findMany({
    where: {
      id: given(only),
      customerId: customer.id,
      status: { in: [...LiveDomainStatus.literals] },
      RAW: (domain) => given(isReached(domain)),
    },
    extras: withIncluded,
    with: { ...Renewals.withBilled("any"), ...withPlanned },
    orderBy: { id: "asc" },
  });
  const extensionOf = yield* Renewals.extensionsOf(all, buyer);
  const taxedAs = yield* Taxes.ofDomains;
  const invoicedOn = yield* Renewals.invoicedOn;
  const last = yield* reached;
  return yield* Effect.forEach(
    all,
    Effect.fnUntraced(function* (domain) {
      const { autoRenew, gateway, id, name, nextDue: day, planned, status, years } = domain;
      const extension = yield* extensionOf(domain);
      const linesFor = (period: Cycle.Period) =>
        Renewals.domainLines(domain, extension, buyer, {
          amount: due(termPrice(domain, planned, period.start), buyer.terms, taxedAs(name)),
          period,
          years,
        });
      // Who wants a domain back from redemption has to say so, as that costs much more.
      const isChangeable = status !== "redemption";
      const isAutomatic = autoRenew && isChangeable;
      const { limits, next, start } = Renewals.repeatedDomain(domain);
      const periods =
        isAutomatic && Predicate.isNotNull(start) ? Renewals.periodsUntil(lastStart(limits, last), start, next) : [];
      const { offers } = yield* Renewals.offersFor(domain, extension, buyer, office);
      return {
        what: { _tag: "Domain", id, name, years },
        day,
        isAutomatic,
        isChangeable,
        isAhead: Array.isReadonlyArrayNonEmpty(offers),
        wish: { ...Payments.anyWay, gateway },
        owed: byInvoice(Array.filter(lines, ({ about, renews }) => about === id && renews(day))),
        coming: yield* taxed(
          buyer,
          Array.flatten(
            yield* Effect.forEach(periods, (period) =>
              Effect.map(
                linesFor(period),
                Array.map((line): Coming => ({
                  invoicedOn: invoicedOn("domains", period.start),
                  day: CalendarDate.addDays(period.start, -settings.domainsDueBefore),
                  line,
                })),
              ),
            ),
          ),
        ),
        next: Tax.estimate(buyer.taxes, yield* linesFor({ start: day, end: CalendarDate.addYears(day, years) })),
      } satisfies Known;
    }),
  );
});

/** What the daily work of a day invoices again, and what that comes to for the account with its taxes. */
export const issuedBy = Effect.fn("Outlook.issuedBy")(function* (day: CalendarDate.CalendarDate) {
  const { currency, customer } = yield* Account;
  const buyer = yield* Pricing.buyerOf(customer);
  const repeated = [...Array.flatten(yield* services([], buyer)), ...(yield* domains([], buyer))];
  const issued = Array.flatMap(repeated, ({ coming, isAutomatic, what }) => {
    const comes = isAutomatic ? Array.filter(coming, ({ invoicedOn }) => invoicedOn <= day) : [];
    return Array.isReadonlyArrayNonEmpty(comes) ? [{ what, comes }] : [];
  });
  const all = Array.sort(Array.flatMap(issued, Struct.get("comes")), byDay);
  return {
    renews: Array.map(issued, Struct.get("what")),
    total: sumOf(Struct.pick(currency, ["code", "decimals"]), Array.map(all, Struct.get("amount"))),
    dueOn: Option.getOrNull(Option.map(Array.head(all), ({ day: first }) => first)),
  };
});

const rounded = (amount: number) => Amount.Amount.make(Number.round(amount, 0));

const monthsOf = Renewing.match({ Service: ({ cycle }) => Cycle.monthsOf(cycle), Domain: ({ years }) => 12 * years });

/** What a month of all that renews itself comes to for somebody, however often it is invoiced, and the taxes among it. */
export const monthFor = Effect.fn("Outlook.monthFor")(function* (buyer: Pricing.Buyer) {
  const all = [...Array.flatten(yield* services([], buyer)), ...(yield* domains([], buyer))];
  const monthly = (part: (next: Tax.Totals) => Amount.Amount) =>
    pipe(
      Array.filter(all, Struct.get("isAutomatic")),
      Array.map(({ next, what }) => part(next) / monthsOf(what)),
      Number.sumAll,
    );
  const isEstimate = Array.some(all, ({ isAutomatic, next }) => isAutomatic && next.isEstimate);
  return {
    taxes: perhaps(isEstimate, yield* accountMoney(rounded(monthly(Tax.taxesOf)))),
    total: perhaps(isEstimate, yield* accountMoney(rounded(monthly(Struct.get("total"))))),
  };
});

/** What the account pays for again, as far as whoever asks may see it. */
const paidAgain = Effect.fnUntraced(function* (sees: (needed: ContactPermission) => boolean) {
  const { customer } = yield* Account;
  const buyer = yield* Pricing.buyerOf(customer);
  const lines = yield* owed;
  const seen = <E, R>(needed: ContactPermission, parts: Effect.Effect<ReadonlyArray<Known>, E, R>) =>
    sees(needed) ? parts : Effect.succeed([]);
  return [
    ...(yield* seen("services", Effect.map(services(lines, buyer), Array.flatten))),
    ...(yield* seen("domains", domains(lines, buyer))),
  ];
});

const seenBy = (session: CustomerSession) => paidAgain((needed) => mayAccess(session, needed));

/** The same for them, what is due first before the rest. */
export const view = Effect.fn("Outlook.view")(function* (session: CustomerSession, { first }: OutlookFilter) {
  const billing = yield* billingFor(session);
  const all = Array.sort(yield* seenBy(session), byDay);
  return {
    entries: yield* Effect.forEach(first === undefined ? all : Array.take(all, first), (known) =>
      entryOf(known, billing),
    ),
    count: all.length,
  } satisfies Outlook;
});

/** The next invoice that will be issued by itself for each of them, and by what it can be charged, one after the other. */
export const invoiced = Effect.fn("Outlook.invoiced")(function* (session: CustomerSession) {
  const chargedFor = yield* Payments.chargedFor(session);
  return Array.flatMap(yield* seenBy(session), ({ coming, isAutomatic, what, wish }) =>
    isAutomatic
      ? Array.map(Array.take(coming, 1), (each) => ({
          ...each,
          what,
          methods: chargedFor(wish, each.amount.amount, what.id),
        }))
      : [],
  );
});

/** The day on which something of the account is invoiced again by itself, whoever may see what it is. */
export const renewedOn = Effect.gen(function* () {
  const known = yield* paidAgain(Function.constTrue);
  const days = Array.flatMap(known, ({ coming, isAutomatic }) =>
    isAutomatic ? Array.map(Array.take(coming, 1), Struct.get("invoicedOn")) : [],
  );
  return Array.isReadonlyArrayNonEmpty(days) ? Array.min(days, Order.String) : null;
}).pipe(Effect.withSpan("Outlook.renewedOn"));

/** The day on which the account gets its next invoice by itself, with what staff have planned. */
export const nextInvoiceOn = Effect.gen(function* () {
  const days = Array.filter([yield* renewedOn, yield* Billables.nextDay], Predicate.isNotNull);
  return Array.isReadonlyArrayNonEmpty(days) ? Array.min(days, Order.String) : null;
}).pipe(Effect.withSpan("Outlook.nextInvoiceOn"));

/** What is paid for a service next, with the add-ons that are due together with it. Nothing if it is never due again. */
export const ofService = Effect.fn("Outlook.ofService")(function* (session: CustomerSession, id: ServiceId) {
  const { customer } = yield* Account;
  const found = Array.flatten(yield* services(yield* owed, yield* Pricing.buyerOf(customer), id));
  const own = Array.findFirst(found, ({ what }) => what.id === id);
  return Option.isNone(own) ? null : yield* entryOf(own.value, yield* billingFor(session));
});

/**
 * What a period of a service costs now with the add-ons that are billed as often, with the taxes among it, and the next invoice
 * for it that comes by itself.
 */
export const costOf = Effect.fn("Outlook.costOf")(function* (id: ServiceId) {
  const { customer } = yield* Account;
  const buyer = yield* Pricing.buyerOf(customer);
  // The plan that it gets later says nothing of what it costs until then.
  const all = Array.map(yield* findServices(id), (service) => ({ ...service, changesOn: null }));
  const own = Array.findFirst(all, (service) => service.id === id);
  if (Option.isNone(own)) return { cost: null, next: null };
  const together = Array.filter(all, (service) => service.cycle === own.value.cycle && !isEnding(service));
  const parts = Array.getSomes(yield* Effect.forEach(together, (each) => priced(each, buyer, false)));
  const totals = Tax.estimate(buyer.taxes, Array.map(parts, Struct.get("next")));
  const known = Array.flatten(yield* services([], buyer, id));
  const [next] = Option.match(
    Array.findFirst(known, ({ what }) => what.id === id),
    { onNone: () => [], onSome: Struct.get("coming") },
  );
  return {
    cost: Array.isReadonlyArrayEmpty(parts)
      ? null
      : {
          total: perhaps(totals.isEstimate, yield* accountMoney(totals.total)),
          taxes: perhaps(totals.isEstimate, yield* accountMoney(Tax.taxesOf(totals))),
        },
    next: next ?? null,
  };
});

/** What is paid for a domain next. Nothing if it is not here, or not any more. */
export const ofDomain = Effect.fn("Outlook.ofDomain")(function* (session: CustomerSession, id: DomainId) {
  const { customer } = yield* Account;
  const [own] = yield* domains(yield* owed, yield* Pricing.buyerOf(customer), id);
  return own === undefined ? null : yield* entryOf(own, yield* billingFor(session));
});

/** The extras of a domain that wait for their first payment, for whoever sees the invoices. */
export const extrasOf = Effect.fn("Outlook.extrasOf")(function* (
  session: CustomerSession,
  { id, nextDue }: Pick<DomainView, "id" | "nextDue">,
) {
  if (!mayAccess(session, "billing")) return [];
  const lines = Array.filter(yield* owed, ({ about, renews }) => about === id && !renews(nextDue));
  return Array.flatMap(lines, ({ amount: price, extra, invoice }) =>
    extra === null ? [] : [{ extra, price, invoice: invoiceName(invoice) }],
  );
});

/** The next invoice for a domain that comes by itself, for staff. Nothing if none does. */
export const invoiceOfDomain = Effect.fn("Outlook.invoiceOfDomain")(function* (id: DomainId) {
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const [own] = yield* domains(yield* owed, yield* Pricing.buyerOf(customer), id);
  if (own === undefined || !own.isAutomatic || Array.isReadonlyArrayNonEmpty(own.owed)) return null;
  // It may be years away, further than what the outlook lists.
  const on = (yield* Renewals.invoicedOn)("domains", own.day);
  return CalendarDate.isAfter(on, today)
    ? { on, amount: perhaps(own.next.isEstimate, yield* accountMoney(own.next.total)) }
    : null;
});

const titles = ["source", "product", "domain", "cycle", "nextDue", "gateway", "autoRenew", "amount"] as const;

const nothing: Cell = { _tag: "Nothing" };

const cellsOf = ({ day, isAutomatic, method, price, what }: OutlookEntry): Record<(typeof titles)[number], Cell> => ({
  ...(what._tag === "Domain"
    ? {
        source: { _tag: "Source", value: "domain" },
        product: nothing,
        domain: { _tag: "Domain", value: what.name },
        cycle: { _tag: "Term", value: what.years },
      }
    : {
        source: { _tag: "Source", value: "product" },
        product: { _tag: "Text", value: what.product },
        domain: what.domain === null ? nothing : { _tag: "Domain", value: what.domain },
        cycle: { _tag: "Term", value: what.cycle },
      }),
  nextDue: { _tag: "Day", value: day },
  gateway: method === null ? nothing : { _tag: "Text", value: method.name === "" ? method.label : method.name },
  autoRenew: { _tag: "Answer", value: isAutomatic },
  amount: { _tag: "Money", value: price },
});

/** The same as a file for a spreadsheet. */
export const file = Effect.fn("Outlook.file")(function* (session: CustomerSession) {
  const { entries } = yield* view(session, {});
  return yield* OwnFiles.table(session, "renewals", titles, () => Array.map(entries, cellsOf));
});
