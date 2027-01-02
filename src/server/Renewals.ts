/**
 * Raises the invoices for what a customer keeps: services, their add-ons and
 * domains. Customers can also renew domains and services in an order.
 */
import { and, eq, ne, or, sql } from "drizzle-orm";
import { Array, Effect, HashMap, Option, Order, pipe, Predicate, Record, Result, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { type BillableInput, costOf, type PlanInput } from "#domain/Billables";
import * as CalendarDate from "#domain/CalendarDate";
import type { Cart } from "#domain/Cart";
import * as Cycle from "#domain/Cycle";
import { agree, type Agreed, charged, due, offCharged } from "#domain/Discount";
import type { LatePhase, Renewable, RenewableFilter } from "#domain/Domains";
import { Refused } from "#domain/Errors";
import { daysOf, type LateTerm, stageAfter, usualPeriods } from "#domain/Extensions";
import { type BillableId, CustomerId, type DomainId, type ServiceId } from "#domain/Ids";
import { type DueInvoicing, usualDays } from "#domain/Invoices";
import { type Money, perhaps } from "#domain/Money";
import { oneMore, pageOf } from "#domain/Page";
import * as Proration from "#domain/Proration";
import { type Charged, chargedAlong, chosenFor } from "#domain/Pursuit";
import type {
  DueDayMove,
  DueDayQuote,
  Movable,
  RenewalChoice,
  RenewalFilter,
  RenewalOffer,
  UpcomingRenewals,
} from "#domain/Renewals";
import { type Renewed as Kind, renewedAs, type Settings } from "#domain/Settings";
import type { Taxable } from "#domain/Tax";
import * as Tax from "#domain/Tax";
import { holds } from "#domain/Terms";
import {
  BilledServiceStatus,
  type Invoicing,
  isBilledService,
  isLiveDomain,
  LiveDomainStatus,
} from "#domain/Vocabulary";
import { during, named } from "#localization/Counted";

import * as Assessing from "./Assessing.ts";
import * as Billables from "./Billables.ts";
import * as CartPricing from "./CartPricing.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { given, matching, searchable } from "./database/Search.ts";
import * as Domains from "./Domains.ts";
import { isIncluded, termPrice, withIncluded, withIncluding } from "./IncludedDomains.ts";
import * as Invoices from "./Invoices.ts";
import * as Ledger from "./Ledger.ts";
import * as Mergers from "./Mergers.ts";
import * as Metering from "./Metering.ts";
import {
  Account,
  accountWording,
  among,
  asked,
  auditAccount,
  expectedOf,
  inPart,
  inquiry,
  known,
  ofAccount,
  Office,
  operation,
  withAccount,
} from "./Operation.ts";
import type * as Payments from "./Payments.ts";
import * as PlannedChanges from "./PlannedChanges.ts";
import {
  agreedFor,
  type Coming,
  isGuaranteed,
  lastStart,
  type Planned,
  plannedFor,
  withPlanned,
} from "./PlannedPrices.ts";
import * as Postponements from "./Postponements.ts";
import * as Pricing from "./Pricing.ts";
import { namedNow } from "./Purchases.ts";
import * as Reach from "./Reach.ts";
import { itemName, itemTaxable, ofInvoice, ofProduct, ofService, serviceName } from "./Reference.ts";
import * as Services from "./Services.ts";
import * as Several from "./Several.ts";
import * as Taxes from "./Taxes.ts";
import { termsOf } from "./Terms.ts";
import * as Upgrades from "./Upgrades.ts";

/** The periods that begin up to a day. There is more than one if the daily work has not run for long. */
export const periodsUntil = (
  last: CalendarDate.CalendarDate,
  start: CalendarDate.CalendarDate,
  next: (start: CalendarDate.CalendarDate) => Option.Option<CalendarDate.CalendarDate>,
): ReadonlyArray<Cycle.Period> =>
  Array.unfold(start, (from: CalendarDate.CalendarDate) =>
    from > last
      ? Option.none()
      : Option.map(next(from), (end) => [{ start: from, end } satisfies Cycle.Period, end] as const),
  );

/** How many days before a period begins it is due. */
const dueBefore = (kind: Kind, { domainsDueBefore }: Pick<Settings, "domainsDueBefore">) =>
  kind === "domains" ? domainsDueBefore : 0;

/** The last day on which a period may begin for which a customer gets an invoice today. */
export const horizon = Effect.map(Office, ({ settings, today }) => (kind: Kind, customer: Charged) => {
  const dueOn = CalendarDate.addDays(today, settings.invoiceDaysBefore[kind]);
  return CalendarDate.addDays(chargedAlong(dueOn, settings, customer), dueBefore(kind, settings));
});

/**
 * The day on which the invoice for a period is issued. How early that is differs between what is paid monthly or yearly, and
 * who is charged earlier than others gets it as much earlier, to know of the charge as long as they do.
 */
const issueDay = Effect.map(
  Office,
  ({ settings }) =>
    (kind: Kind, customer: Charged, start: CalendarDate.CalendarDate): CalendarDate.CalendarDate => {
      const dueOn = CalendarDate.addDays(start, -dueBefore(kind, settings));
      const chosen = chosenFor(dueOn, settings, customer);
      const from = chosen === null ? dueOn : CalendarDate.addDays(chosen, settings.chargeDaysBefore);
      return CalendarDate.addDays(from, -settings.invoiceDaysBefore[kind]);
    },
);

/**
 * The day on which an account gets the invoice for a period. What should have been before is issued next, or when staff
 * have said.
 */
export const invoiceDays = Effect.fnUntraced(function* (ids: ReadonlyArray<CustomerId>) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const dayOf = yield* issueDay;
  const customers = yield* read.query.customers.findMany({
    columns: { id: true, chargeDay: true, chargeExempt: true },
    with: { group: { columns: { chargeExempt: true } } },
    where: { id: { in: [...ids] } },
  });
  const postponed = yield* read.query.postponements.findMany({
    columns: { ...Postponements.ofPostponements.columns, customerId: true },
    where: { customerId: { in: [...ids] } },
  });
  return (id: CustomerId) => {
    const wishes: Charged = Option.match(
      Array.findFirst(customers, (each) => each.id === id),
      {
        onNone: () => ({ chargeDay: null, chargeExempt: false }),
        onSome: (customer) => ({ ...customer, chargeExempt: holds("chargeExempt", customer, customer.group) }),
      },
    );
    const own = Array.filter(postponed, ({ customerId }) => customerId === id);
    const from = Postponements.movedBy(own, "invoice")(today);
    return (kind: Kind, start: CalendarDate.CalendarDate) => CalendarDate.max(from, dayOf(kind, wishes, start));
  };
});

export const invoicedOn = Effect.gen(function* () {
  const { customer } = yield* Account;
  return (yield* invoiceDays([customer.id]))(customer.id);
});

/** Something that is paid for again and again, as far as its periods follow from it. */
export interface Repeated extends Coming {
  readonly what: Invoices.Renewable;
  readonly kind: Kind;
}

export const repeated = Effect.fnUntraced(function* (service: Upgrades.Renewed) {
  const { cycle, id } = service;
  if (!Cycle.isRecurring(cycle)) return Option.none<Repeated>();
  return Option.some<Repeated>({
    what: { serviceId: id },
    kind: renewedAs(cycle),
    ...(yield* Services.comingOf(service)),
  });
});

export const repeatedDomain = (domain: Domains.Domain): Repeated => ({
  what: { domainId: domain.id },
  kind: "domains",
  ...Domains.comingOf(domain),
});

/** The periods to invoice today. If that is the rule, there is one at a time, and none while one is unpaid. */
const periodsToday = Effect.fnUntraced(function* ({ kind, limits, next, start, what }: Repeated) {
  const { settings } = yield* Office;
  const { customer } = yield* Account;
  const last = (yield* horizon)(kind, customer);
  const periods = Predicate.isNull(start) ? [] : periodsUntil(lastStart(limits, last), start, next);
  if (!settings.onlyOneUnpaid || !Array.isReadonlyArrayNonEmpty(periods)) return periods;
  return (yield* Invoices.isOwed(what)) ? [] : Array.take(periods, 1);
});

/**
 * The customers of services that are to get another plan or term with a renewal which is invoiced today. How early that
 * is, and until when they are billed, is as it is with the new plan.
 */
export const billedAnew = Effect.gen(function* () {
  const { read } = yield* Database;
  const services = yield* read.query.services.findMany({
    where: { status: { in: [...BilledServiceStatus.literals] }, upgrades: PlannedChanges.isPlanned },
  });
  const found = yield* Effect.forEach(
    yield* Upgrades.asRenewed(services),
    Effect.fnUntraced(function* (service) {
      const periods = yield* ofAccount(service.customerId)(
        Effect.gen(function* () {
          const of = yield* repeated(service);
          return Option.isNone(of) ? [] : yield* periodsToday(of.value);
        }),
      );
      return Array.isReadonlyArrayNonEmpty(periods) ? [service.customerId] : [];
    }),
  );
  return Array.dedupe(Array.flatten(found));
});

/** The next period, however far away it is. Nobody has to pay two in advance because of a mistake. */
const nextPeriod = Effect.fnUntraced(function* ({ limits, next, start, what }: Repeated) {
  if (yield* Invoices.isOwed(what)) return yield* Ledger.refuse("invoice_renewal_exists");
  return Predicate.isNull(start) ? [] : periodsUntil(lastStart(limits, start), start, next);
});

/** What decides what a renewal of a service costs, beside the service. */
interface Renewing {
  readonly product: Pricing.Product | undefined;
  readonly buyer: Pricing.Buyer;
  readonly planned: Planned | null;
  /** Which renewal it is, and the day on which its period begins. */
  readonly renewal: number;
  readonly start: CalendarDate.CalendarDate;
}

/**
 * What a renewal of a service costs: what was agreed, until the day of a
 * planned change of its price or the end of its promotion. The new or the
 * regular price is agreed from then on. As long as the price is guaranteed, a
 * promotion goes on.
 */
const agreedPrice = Effect.fnUntraced(function* (
  service: Upgrades.Renewed,
  { buyer, planned, product, renewal, start }: Renewing,
) {
  const price = agreedFor(service, planned, start);
  const agreed = { price, isNew: price !== service.recurringAmount };
  if (agreed.isNew || isGuaranteed(service, start)) return agreed;
  if (product === undefined || Predicate.isNull(service.promotionId)) return agreed;
  const { choices, regularPrice } = service;
  const fees = regularPrice === null ? null : { price: regularPrice, setup: Amount.zero };
  const listed = yield* Pricing.list(product, buyer, { ...service, has: choices, fees }).pipe(
    Effect.asSome,
    // The product is not sold like this any more.
    Effect.catchTag("Refused", () => Effect.succeedNone),
  );
  if (Option.isNone(listed)) return agreed;
  const { price: regular, lowered } = yield* Pricing.renewalOf(
    service.promotionId,
    product,
    listed.value,
    renewal,
    buyer,
  );
  return lowered ? agreed : { price: agree(regular), isNew: true };
});

const productOf = ({ productId }: Pick<Services.Service, "productId">, { currency }: Pricing.Buyer) =>
  Predicate.isNull(productId) ? Effect.undefined : known(Pricing.findProduct(productId, currency));

/** A line that bills a service for a period, with the price that is agreed from then on. */
interface Renewal {
  readonly service: Upgrades.Renewed;
  readonly price: Agreed;
  readonly isNew: boolean;
  readonly line: Invoices.Line & { readonly period: Cycle.Period };
}

/** Prices periods of a service that follow each other, up to the day on which it ends, if there is one. */
export const pricedPeriods = Effect.fnUntraced(function* (
  service: Upgrades.Renewed,
  buyer: Pricing.Buyer,
  periods: ReadonlyArray<Cycle.Period>,
  endsOn: CalendarDate.CalendarDate | null,
) {
  const { wording } = buyer;
  const { custom } = service;
  const product = yield* productOf(service, buyer);
  const first = yield* Upgrades.nextRenewal(service.id);
  // What was planned for its price is about the plan that it has now.
  const planned = Predicate.isNull(service.changesOn) ? ((yield* plannedFor({ serviceId: service.id })) ?? null) : null;
  const item = { custom, product: product ?? null };
  const about = namedNow({ ...item, ...Struct.pick(service, ["domain", "quantity"]) });
  const name = named(wording, wording.translate(itemName(item)), service);
  const taxed = itemTaxable(item);
  return yield* Effect.forEach(periods, (period, index) =>
    Effect.map(
      agreedPrice(service, { product, buyer, planned, renewal: first + index, start: period.start }),
      ({ isNew, price }): Renewal => {
        const full = due(price, buyer.terms, taxed);
        // Nobody pays for days on which there is no service any more.
        const isCut = Predicate.isNotNull(endsOn) && endsOn < period.end;
        const paidFor = isCut ? { start: period.start, end: endsOn } : period;
        const amount = isCut ? Proration.before(full, period, endsOn) : full;
        const share = { price: full, days: Cycle.daysOf(paidFor), of: Cycle.daysOf(period), amount };
        return {
          service,
          price,
          isNew,
          line: {
            kind: "service",
            serviceId: service.id,
            // It may be billed as what it becomes with this renewal.
            about,
            description: during(wording, name, paidFor),
            amount,
            ...taxed,
            period: paidFor,
            parts: Proration.explained(Proration.named(name, [share])),
          },
        };
      },
    ),
  );
});

/** Keeps the prices that are agreed from now on. */
const keepPrices = (renewals: ReadonlyArray<Renewal>) =>
  Effect.forEach(
    Array.filter(renewals, ({ isNew }) => isNew),
    ({ price, service }) => Upgrades.agreeOn(service, price),
    { discard: true },
  );

/** The fee for renewing a domain in a stage after its expiry. */
const lateLine = Effect.fnUntraced(function* (
  { id, name }: Domains.Domain,
  { fee, stage }: LateTerm,
  { terms, wording }: Pricing.Buyer,
) {
  const taxed = (yield* Taxes.ofDomains)(name);
  return {
    kind: "domain_late",
    domainId: id,
    description: wording.messages.invoice.late[stage](wording.format.host(name)),
    amount: charged(fee, terms, taxed),
    ...taxed,
  } satisfies Invoices.Line;
});

/**
 * The extras of a domain with the time that they are billed for already, perhaps apart from their domain, and the service
 * that includes it.
 */
export const withBilled = (which: "any" | "paid") => ({
  ...withIncluding,
  extras: {
    ...Domains.withExtras.extras,
    with: {
      lines: {
        columns: { periodStart: true, periodEnd: true } as const,
        where: {
          OR: [Invoices.settled, ...(which === "any" ? [Invoices.open] : [])],
        },
      },
    },
  },
});

export interface Billed extends Domains.Domain {
  readonly includedUntil: CalendarDate.CalendarDate | null;
  readonly including: Parameters<typeof itemName>[0] | null;
  readonly extras: ReadonlyArray<Domains.Extra & { readonly lines: Parameters<typeof Invoices.paidThrough>[1] }>;
}

interface Term {
  readonly amount: Amount.Amount;
  readonly period: Cycle.Period;
  readonly years: number;
}

/**
 * What is charged for renewing a domain after its expiry. Once a renewal is
 * paid the fee is too, although the registrar may still be busy with it.
 */
const feeNow = (domain: Domains.Domain, extension: Pricing.OfferedExtension) =>
  Domains.awaitsRenewal(domain)
    ? Effect.succeedNone
    : Effect.map(
        Domains.lateTerms(domain, extension),
        Array.findFirst(({ fee, stage }) => stage === domain.status && fee > 0),
      );

/** What a renewal of a domain costs: its years, its extras during them, and a fee if it has expired. */
export const domainLines = Effect.fnUntraced(function* (
  domain: Billed,
  extension: Pricing.OfferedExtension,
  buyer: Pricing.Buyer,
  { amount, period, years }: Term,
) {
  const { terms, wording } = buyer;
  const { id, including, name } = domain;
  const taxed = (yield* Taxes.ofDomains)(name);
  const late = yield* feeNow(domain, extension);
  const renewal = wording.messages.invoice.renewal(wording.format.host(name), wording.format.count(years));
  const extraLines = yield* Effect.forEach(
    Domains.renewedExtras(domain),
    Effect.fnUntraced(function* ({ extra, id: domainExtraId, lines: billed, recurringAmount }) {
      const start = Invoices.paidThrough(period.start, billed);
      const open = Domains.yearsOwed(start, period.end);
      if (open <= 0) return [];
      const line = yield* Pricing.extraLine(
        wording,
        { extra, name, period: { start, end: period.end } },
        Amount.times(due(recurringAmount, terms, taxed), open),
      );
      return [{ ...line, domainExtraId }];
    }),
  );
  const lines: ReadonlyArray<Invoices.Line> = [
    {
      kind: "domain_renew",
      domainId: id,
      description:
        including === null || amount > 0
          ? renewal
          : `${renewal}\n· ${wording.messages.invoice.includedWith(wording.translate(itemName(including)))}`,
      amount,
      ...taxed,
      period,
    },
    ...Array.flatten(extraLines),
    ...(Option.isSome(late) ? [yield* lateLine(domain, late.value, buyer)] : []),
  ];
  return lines;
});

/** The extensions of some domains, found at once. */
export const extensionsOf = Effect.fnUntraced(function* (domains: ReadonlyArray<Domains.Domain>, buyer: Pricing.Buyer) {
  const found = yield* Pricing.findExtensions(buyer, Array.map(domains, Struct.get("extension")));
  return ({ extension }: Domains.Domain) =>
    known(Effect.succeed(Option.getOrUndefined(Array.findFirst(found, ({ tld }) => tld === extension))));
});

/** Nobody pays further ahead, as no registry registers a domain for longer. */
export const mostYears = 10;

/**
 * For how many years the customer of a domain can renew it today at what
 * price, or from when on. There are none if it is too late, or if nobody has
 * ever said what it costs. One that a service includes is renewed by itself,
 * and can only be asked for once it is late.
 */
export const offersFor = Effect.fnUntraced(function* (
  domain: Billed,
  extension: Pricing.OfferedExtension,
  { terms }: Pricing.Buyer,
  { today }: Pick<Office["Service"], "today">,
) {
  const { expiresOn, name, nextDue, recurringAmount, status, years: usual } = domain;
  const taxed = (yield* Taxes.ofDomains)(name);
  const included = isIncluded(domain, nextDue);
  if (included && status === "active") return { from: null, offers: [] };
  const isInTime =
    status === "active" || Array.some(yield* Domains.lateTerms(domain, extension), ({ stage }) => stage === status);
  // The price list says nothing about a name for which the registry wants more.
  const prices = Predicate.isNull(domain.premium) ? extension.prices : [];
  const listed = Array.flatMap(prices, ({ renew, years }) =>
    Predicate.isNull(renew) ? [] : [{ years, amount: charged(renew, terms, taxed) }],
  );
  // Where nothing is listed, what was agreed holds.
  const agreed = recurringAmount === 0 ? [] : [{ years: usual, amount: due(recurringAmount, terms, taxed) }];
  const offered = included
    ? [{ years: usual, amount: Amount.zero }]
    : Array.isReadonlyArrayNonEmpty(listed)
      ? listed
      : agreed;
  const all = isInTime ? offered : [];
  if (!Array.isReadonlyArrayNonEmpty(all)) return { from: null, offers: [] };
  const daysBefore = extension.renewDaysBefore ?? usualPeriods(extension.tld).renewDaysBefore;
  const begins = [
    CalendarDate.addYears(nextDue, all[0].years - mostYears),
    ...(daysBefore === undefined
      ? []
      : [CalendarDate.addDays(CalendarDate.max(expiresOn ?? nextDue, nextDue), 0 - daysBefore)]),
  ];
  const from = Array.reduce(begins, today, CalendarDate.max);
  return from > today
    ? { from, offers: [] }
    : {
        from: null,
        offers: Array.filter(
          all,
          ({ years }) => CalendarDate.addYears(nextDue, years) <= CalendarDate.addYears(today, mostYears),
        ),
      };
});

const termFrom = ({ nextDue: start }: Domains.Domain, { amount, years }: Pick<Term, "amount" | "years">): Term => ({
  amount,
  years,
  period: { start, end: CalendarDate.addYears(start, years) },
});

/** What the next term of a domain costs a buyer, with all that is renewed together with it. */
const nextLines = Effect.fnUntraced(function* (
  domain: Billed & { readonly planned: Planned | null },
  extension: Pricing.OfferedExtension,
  buyer: Pricing.Buyer,
) {
  const { name, nextDue, planned, years } = domain;
  const agreed = termPrice(domain, planned, nextDue);
  const amount = due(agreed, buyer.terms, (yield* Taxes.ofDomains)(name));
  return yield* domainLines(domain, extension, buyer, termFrom(domain, { amount, years }));
});

/** What the next term of a domain would cost the customer of the account if it were theirs, taxes included. */
export const costOfNext = Effect.fn("Renewals.costOfNext")(function* (id: DomainId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const domain = yield* asked(
    read.query.domains.findFirst({
      where: { id },
      extras: withIncluded,
      with: { ...withBilled("paid"), ...withPlanned },
    }),
  );
  const buyer = yield* Pricing.buyerOf(customer);
  const extension = yield* Pricing.findExtension(buyer, domain.extension);
  return yield* expectedOf(buyer.taxes, yield* nextLines(domain, extension, buyer));
});

/**
 * What a domain of the account goes through after its expiry, and what a renewal costs in each stage. The first begins
 * with the day of the expiry itself.
 */
export const phases = Effect.fn("Renewals.phases")(function* (id: DomainId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const domain = yield* asked(
    read.query.domains.findFirst({
      where: { id, customerId: customer.id },
      extras: withIncluded,
      with: { ...withBilled("paid"), ...withPlanned },
    }),
  );
  const { expiresOn, status } = domain;
  if (!isLiveDomain(status) || Predicate.isNull(expiresOn)) return [];
  const buyer = yield* Pricing.buyerOf(customer);
  const extension = yield* Pricing.findExtension(buyer, domain.extension);
  const usual = yield* nextLines({ ...domain, status: "active" }, extension, buyer);
  const costs = (lines: ReadonlyArray<Invoices.Line>) => expectedOf(buyer.taxes, lines);
  const late = Array.filter(yield* Domains.lateTerms(domain, extension), ({ days }) => days > 0);
  return yield* Effect.forEach(
    late,
    Effect.fnUntraced(function* (term, index) {
      const before = daysOf(Array.take(late, index));
      const renewal = yield* costs(usual);
      const total = yield* costs(term.fee === 0 ? usual : [...usual, yield* lateLine(domain, term, buyer)]);
      return {
        stage: term.stage,
        from: CalendarDate.addDays(expiresOn, index === 0 ? 0 : before + 1),
        until: CalendarDate.addDays(expiresOn, before + term.days),
        renewal,
        fee: { ...total, amount: Amount.subtract(total.amount, renewal.amount) },
        total,
      } satisfies LatePhase;
    }),
  );
});

/** The domains that the customer can renew, now or later, those that expire first before the others. */
export const renewable = Effect.fn("Renewals.renewable")(function* ({
  before,
  domains,
  limit,
  search,
}: RenewableFilter) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const office = yield* Office;
  const buyer = yield* Pricing.buyerOf(customer);
  const found = yield* read.query.domains.findMany({
    where: {
      ...(domains === undefined ? {} : { id: { in: [...domains] } }),
      customerId: customer.id,
      status: { in: [...LiveDomainStatus.literals] },
      RAW: (domain) =>
        given(
          and(
            matching(search, searchable.domain(domain)),
            before === undefined
              ? undefined
              : sql`(${domain.nextDue}, ${domain.id}) > (select ${tables.domains.nextDue}, ${tables.domains.id} from ${tables.domains} where ${eq(tables.domains.id, before)})`,
          ),
        ),
    },
    extras: withIncluded,
    with: withBilled("paid"),
    orderBy: { nextDue: "asc", id: "asc" },
    limit: oneMore({ limit }),
  });
  const extensionOf = yield* extensionsOf(found, buyer);
  const taxedAs = yield* Taxes.ofDomains;
  const { entries, next } = pageOf(found, { limit });
  const shown = yield* Effect.forEach(
    entries,
    Effect.fnUntraced(function* (domain) {
      const extension = yield* extensionOf(domain);
      const { from, offers } = yield* offersFor(domain, extension, buyer, office);
      const what = taxedAs(domain.name);
      const fee = Option.map(yield* feeNow(domain, extension), (term) => charged(term.fee, buyer.terms, what));
      return {
        ...Struct.pick(domain, ["id", "name", "status", "expiresOn", "nextDue"]),
        from,
        offers: yield* Effect.forEach(offers, (offer) =>
          Effect.gen(function* () {
            const lines = yield* domainLines(domain, extension, buyer, termFrom(domain, offer));
            return { years: offer.years, price: yield* expectedOf(buyer.taxes, lines) };
          }),
        ),
        fee: yield* expectedOf(buyer.taxes, [{ ...what, amount: Option.getOrElse(fee, () => Amount.zero) }]),
      } satisfies Renewable;
    }),
  );
  return {
    entries: Array.filter(shown, ({ from, offers }) => Predicate.isNotNull(from) || offers.length > 0),
    next,
  };
});

/** What it costs to renew a domain today for so many years. */
const renewalOf = Effect.fnUntraced(function* (
  domain: Billed,
  extension: Pricing.OfferedExtension,
  years: number,
  buyer: Pricing.Buyer,
) {
  const { offers } = yield* offersFor(domain, extension, buyer, yield* Office);
  const offer = Array.findFirst(offers, (one) => one.years === years);
  if (Option.isNone(offer)) return yield* Ledger.refuse("domain_not_renewable");
  const term = termFrom(domain, offer.value);
  return { domain, years, period: term.period, lines: yield* domainLines(domain, extension, buyer, term) };
});
type DomainRenewal = Effect.Success<ReturnType<typeof renewalOf>>;

/** What the renewals in a cart cost that name the customer's own domains. */
export const priced = Effect.fn("Renewals.priced")(function* (renewals: Cart["renewals"], buyer: Pricing.Buyer) {
  if (Array.isReadonlyArrayEmpty(renewals)) return [];
  const { read } = yield* Database;
  const isReached = yield* Reach.ofDomains;
  const domains = Predicate.isNull(buyer.id)
    ? []
    : yield* read.query.domains.findMany({
        where: {
          id: { in: Array.map(renewals, Struct.get("domainId")) },
          customerId: buyer.id,
          RAW: (domain) => given(isReached(domain)),
        },
        extras: withIncluded,
        with: withBilled("paid"),
      });
  const extensionOf = yield* extensionsOf(domains, buyer);
  return yield* Effect.forEach(renewals, ({ domainId, years }, index) =>
    Effect.gen(function* () {
      const domain = Array.findFirst(domains, ({ id }) => id === domainId);
      if (Option.isNone(domain)) return yield* Ledger.refuse("domain_not_renewable");
      return yield* renewalOf(domain.value, yield* extensionOf(domain.value), years, buyer);
    }).pipe(inPart(`renewals.${index}`)),
  );
});

/** A renewal for whoever has a domain, whom the buyer does not know. */
export interface RenewalForOther {
  readonly domain: Pick<Domains.Domain, "extension" | "id" | "name" | "premium">;
  readonly years: number;
  readonly period: Cycle.Period;
  readonly lines: ReadonlyArray<Invoices.Content>;
}

/** What was asked for by the name of a domain. */
type NamedRenewal = ({ readonly _tag: "Own" } & DomainRenewal) | ({ readonly _tag: "Other" } & RenewalForOther);

/**
 * What it costs to renew a domain for whoever has it. They owe nothing afterwards for what is renewed together with it, so
 * that is a part of the price. Nobody is told what it is.
 */
const forOther = Effect.fnUntraced(function* (
  domain: Billed,
  extension: Pricing.OfferedExtension,
  years: number,
  buyer: Pricing.Buyer,
) {
  const taxedAs = yield* Taxes.ofDomains;
  const { format, messages } = buyer.wording;
  const { lines } = yield* renewalOf(domain, extension, years, buyer);
  const { expiresOn, name, nextDue } = domain;
  const start = Domains.awaitsRenewal(domain) ? nextDue : (expiresOn ?? nextDue);
  const period = { start, end: CalendarDate.addYears(start, years) };
  const [together, fees] = Array.partition(lines, (line) =>
    line.kind === "domain_late" ? Result.fail(line) : Result.succeed(line),
  );
  return {
    domain: Struct.pick(domain, ["extension", "id", "name", "premium"]),
    years,
    period,
    lines: [
      {
        description: messages.invoice.renewal(format.host(name), format.count(years)),
        amount: Amount.sumAll(Array.map(together, Struct.get("amount"))),
        ...taxedAs(name),
        period,
      },
      ...Array.map(fees, Struct.pick(["amount", "description", "taxable", "taxClassId"])),
    ],
  } satisfies RenewalForOther;
});

/**
 * What the renewals cost that name a domain, whoever has it, and for how many years each can be renewed. A name that
 * cannot says no more than that, so that nobody learns here whether somebody has it.
 */
const pricedNames = Effect.fnUntraced(function* (
  { renewals, renewedNames }: Pick<Cart, "renewals" | "renewedNames">,
  buyer: Pricing.Buyer,
) {
  if (Array.isReadonlyArrayEmpty(renewedNames)) return [];
  const { read } = yield* Database;
  const office = yield* Office;
  const isReached = yield* Reach.ofDomains;
  const domains = yield* read.query.domains.findMany({
    where: {
      name: { in: Array.map(renewedNames, Struct.get("name")) },
      status: { in: [...LiveDomainStatus.literals] },
      // Whoever may do nothing with a domain of the account cannot do it as a stranger either.
      RAW: (domain) => {
        const within = isReached(domain);
        return given(
          buyer.id === null || within === undefined ? undefined : or(ne(domain.customerId, buyer.id), within),
        );
      },
    },
    extras: withIncluded,
    with: withBilled("paid"),
  });
  const extensionOf = yield* extensionsOf(domains, buyer);
  return yield* Effect.forEach(
    renewedNames,
    Effect.fnUntraced(function* ({ name, years }, index) {
      const refusal = new Refused({ rule: "name_not_renewable", part: `renewedNames.${index}` });
      const found = Array.findFirst(domains, (one) => one.name === name);
      // Its years follow each other, so that it is renewed once in an order.
      if (Option.isNone(found) || Array.some(renewals, ({ domainId }) => domainId === found.value.id)) {
        return { offered: [], renewal: Result.fail(refusal) };
      }
      const isOwn = found.value.customerId === buyer.id;
      // What was agreed on with whoever has it is no price for others, who pay that of the list or not at all.
      const domain = isOwn
        ? found.value
        : { ...found.value, recurringAmount: agree(Amount.zero), includedUntil: null, including: null };
      const extension = yield* extensionOf(domain);
      const { offers } = yield* offersFor(domain, extension, buyer, office);
      const renewal = yield* (
        isOwn
          ? Effect.map(renewalOf(domain, extension, years, buyer), (own): NamedRenewal => ({ _tag: "Own", ...own }))
          : Effect.map(forOther(domain, extension, years, buyer), (one): NamedRenewal => ({ _tag: "Other", ...one }))
      ).pipe(
        Effect.map((one): Result.Result<NamedRenewal, Refused> => Result.succeed(one)),
        Effect.catchTag("Refused", () => Effect.succeed(Result.fail(refusal))),
      );
      return { offered: Array.map(offers, Struct.get("years")), renewal };
    }),
  );
});

/** Bills what was ordered in place of any renewal of these domains that is billed but not paid yet. */
export const take = (renewals: ReadonlyArray<DomainRenewal>) =>
  Effect.forEach(
    renewals,
    ({ domain, period }) =>
      Effect.andThen(Domains.unbill(domain, "any"), Domains.update(domain.id, { nextInvoice: period.end })),
    { discard: true },
  );

/** Has domains and services billed as usual again whose ordered renewals were withdrawn. */
export const resume = (lines: ReadonlyArray<Invoices.Item>) =>
  Effect.forEach(
    lines,
    Effect.fnUntraced(function* (line) {
      const { domainId, kind, serviceId } = line;
      if (kind === "domain_renew" && Predicate.isNotNull(domainId)) {
        yield* Domains.rebill(yield* Domains.domainFrom(domainId), [line]);
      }
      if (kind === "service" && Predicate.isNotNull(serviceId)) {
        yield* Services.rebill(yield* Services.serviceFrom(serviceId), [line]);
      }
    }),
    { discard: true },
  );

/**
 * Takes off the invoice of an order what its customer wanted to pay ahead and
 * has not. It is billed now like any renewal, and owed.
 */
const withdrawAhead = Effect.fnUntraced(function* ({ id, nextInvoice }: Services.Service) {
  if (Predicate.isNull(nextInvoice)) return;
  const { read } = yield* Database;
  const lines = yield* read.query.invoiceItems.findMany({
    where: {
      serviceId: id,
      kind: "service",
      periodStart: { gte: nextInvoice },
      invoice: { status: "unpaid", owed: false },
    },
  });
  const { messages } = yield* accountWording;
  yield* Invoices.unbill(lines, messages.invoice.neverPaid);
});

/** The periods of a service that begin up to a day and are not billed yet. */
const openPeriods = Effect.fnUntraced(function* (service: Upgrades.Renewed, last: CalendarDate.CalendarDate) {
  const of = yield* repeated(service);
  if (Option.isNone(of)) return [];
  const { limits, next, start } = of.value;
  return Predicate.isNull(start) ? [] : periodsUntil(lastStart(limits, last), start, next);
});

/**
 * The next period of a service that its customer wants to pay for before it
 * is invoiced, with its price. The date up to which it is paid for moves when
 * the money is there.
 */
export const ahead = Effect.fnUntraced(function* (service: Upgrades.Renewed, buyer: Pricing.Buyer) {
  const { settings, today } = yield* Office;
  const { cycle, nextInvoice, status } = service;
  yield* Services.requireChangeable(service);
  const isOffered = settings.renewAhead && isBilledService(status) && Cycle.isRecurring(cycle);
  if (!isOffered || Predicate.isNull(nextInvoice)) return yield* Ledger.refuse("renewal_not_offered");
  const product = yield* productOf(service, buyer);
  const days = (product?.renewAhead ?? settings.renewAheadDays)[cycle];
  const [period] = yield* openPeriods(service, CalendarDate.max(nextInvoice, today));
  if (days === 0 || nextInvoice > CalendarDate.addDays(today, days) || period === undefined) {
    return yield* Ledger.refuse("renewal_not_offered");
  }
  return yield* pricedPeriods(service, buyer, [period], yield* Services.lastDayOf(service));
});

/** A service of the account as its renewals bill it. */
const renewedOf = Effect.fnUntraced(function* (id: ServiceId) {
  const [service] = yield* Upgrades.asRenewed([yield* Services.serviceOf(id)]);
  return yield* known(Effect.succeed(service));
});

/** The services that the customer can renew now. */
export const offers = Effect.fn("Renewals.offers")(function* ({ services: ids }: RenewalFilter) {
  const { read } = yield* Database;
  const { customer, currency } = yield* Account;
  const { settings } = yield* Office;
  if (!settings.renewAhead) return [];
  const buyer = yield* Pricing.buyerOf(customer);
  const services = yield* read.query.services.findMany({
    where: {
      customerId: customer.id,
      status: "active",
      ...(ids === undefined ? {} : { OR: [{ id: { in: [...ids] } }, { parentId: { in: [...ids] } }] }),
    },
    with: ofService.with,
    orderBy: { id: "asc" },
  });
  const found = yield* Effect.forEach(yield* Upgrades.asRenewed(services), (service) =>
    ahead(service, buyer).pipe(
      Effect.map(Array.map(({ line }) => ({ line, service }))),
      Effect.catchTag("Refused", () => Effect.succeed([])),
    ),
  );
  const together = Array.groupBy(
    Array.flatten(found),
    ({ line: { period }, service: { id, parentId } }): string => `${parentId ?? id} ${period.start}`,
  );
  // The taxes are rounded once for a service with its add-ons, as when they are ordered.
  return Array.flatMap(Record.values(together), (parts) => {
    const lines = Array.map(parts, Struct.get("line"));
    const { isEstimate } = Tax.estimate(buyer.taxes, lines);
    return Array.zipWith(
      parts,
      Tax.dueByLine(buyer.taxes, Tax.settle(buyer.taxes, lines, null)),
      ({ line: { period }, service }, amount): RenewalOffer => ({
        service: serviceName(service),
        quantity: service.quantity,
        price: perhaps(isEstimate, { amount, currency }),
        period,
      }),
    );
  });
});

type WantedCart = Pick<Cart, "renewals" | "renewedNames" | "renewedServices"> & CartPricing.WantedCart;

/** What a promotion takes off something that is renewed, and how the invoice says so. */
interface Lowered {
  readonly off: Amount.Amount;
  readonly described: string | null;
}
const notLowered: Lowered = { off: Amount.zero, described: null };

/**
 * Takes off the renewal of a domain what a promotion does, if it is for that. It comes off the years alone, which are the
 * first line, and not off what is renewed or paid together with them.
 */
const lowering =
  (promotion: Pricing.Promotion | undefined, { currency, terms, wording: { format, messages } }: Pricing.Buyer) =>
  <A extends Pick<RenewalForOther, "domain" | "years"> & { readonly lines: ReadonlyArray<Invoices.Content> }>(
    renewal: A,
  ): A & Lowered => {
    const { domain, lines, years } = renewal;
    const [first] = lines;
    if (
      promotion === undefined ||
      first === undefined ||
      Predicate.isNotNull(domain.premium) ||
      !Pricing.namesDomain(promotion, { kind: "renew", years }, domain.extension)
    ) {
      return { ...renewal, ...notLowered };
    }
    const off = offCharged(promotion.discount, first.amount, terms, first, currency);
    return off === 0
      ? { ...renewal, ...notLowered }
      : { ...renewal, off, described: messages.invoice.promotion(promotion.code, format.host(domain.name)) };
  };

/** What is left to pay of what a promotion lowers, and what it takes off that. */
const loweredIn = (renewals: ReadonlyArray<Lowered & { readonly lines: ReadonlyArray<Tax.Line> }>) => {
  const all = Array.filter(renewals, ({ off }) => off > 0);
  const off = Amount.sumAll(Array.map(all, Struct.get("off")));
  const before = Amount.sumAll(
    Array.flatMap(all, ({ lines }) => Array.map(Array.take(lines, 1), Struct.get("amount"))),
  );
  return { amount: Amount.subtract(before, off), off };
};

/** What is billed for a renewal, once what a promotion takes off it is taken off. */
const billedFor = <L extends Invoices.Content>({
  described,
  lines,
  off,
}: Lowered & { readonly lines: ReadonlyArray<L> }): ReadonlyArray<L> =>
  Array.map(lines, (line, index) =>
    index === 0 && described !== null
      ? { ...line, amount: Amount.subtract(line.amount, off), description: `${line.description}\n· ${described}` }
      : line,
  );

/** Prices what a cart renews, whose lines are summed up with those of what is new. */
const renewing = Effect.fnUntraced(function* (wanted: WantedCart, buyer: Pricing.Buyer) {
  const { id: customerId } = buyer;
  const services = yield* Effect.forEach(wanted.renewedServices, (id, index) =>
    (Predicate.isNull(customerId)
      ? Ledger.refuse("renewal_not_offered")
      : ofAccount(customerId)(Effect.flatMap(renewedOf(id), (service) => ahead(service, buyer)))
    ).pipe(
      // A cart can be older than whoever is signed in now, and says which part of it is not theirs.
      Effect.catchTag("NotFound", () => Ledger.refuse("renewal_not_offered")),
      inPart(`renewedServices.${index}`),
    ),
  );
  const renewedServices = Array.flatten(services);
  const ownDomains = yield* priced(wanted.renewals, buyer);
  const names = yield* pricedNames(wanted, buyer);
  return (promotion?: Pricing.Promotion) => {
    const lowered = lowering(promotion, buyer);
    const renewals = Array.map(ownDomains, lowered);
    const renewedNames = Array.map(names, ({ offered, renewal }) => ({
      offered,
      renewal: Result.map(renewal, lowered),
    }));
    const domains = [...renewals, ...Array.getSuccesses(Array.map(renewedNames, Struct.get("renewal")))];
    return {
      renewals,
      renewedServices,
      renewedNames,
      off: Amount.sumAll(Array.map(domains, Struct.get("off"))),
      lines: [
        ...Array.map(renewedServices, Struct.get("line")),
        ...Array.flatMap(domains, ({ described, lines, off }) =>
          billedFor<Invoices.Content>({ described, lines, off }),
        ),
      ],
    };
  };
});

/** Prices everything in a cart, what is new and what is renewed, as far as what is new can be ordered. */
export const quoted = Effect.fn("Renewals.quoted")(function* (wanted: WantedCart, buyer: Pricing.Buyer) {
  const { renewed, ...cart } = yield* CartPricing.quoted(wanted, buyer, yield* renewing(wanted, buyer));
  return { ...cart, ...Struct.pick(renewed, ["renewals", "renewedNames", "renewedServices"]) };
});
export type QuotedCart = Effect.Success<ReturnType<typeof quoted>>;

/** The same for a cart that is ordered as a whole or not at all. */
export const cart = Effect.fn("Renewals.cart")(function* (wanted: WantedCart, buyer: Pricing.Buyer) {
  const found = yield* renewing(wanted, buyer);
  // A name that cannot be renewed is told before anything else that is wrong.
  yield* Effect.forEach(found().renewedNames, ({ renewal }) => Effect.fromResult(renewal), { discard: true });
  const { renewed, ...rest } = yield* CartPricing.cart(wanted, buyer, found);
  const { renewals, renewedNames, renewedServices } = renewed;
  const [own, others] = Array.partition(Array.getSuccesses(Array.map(renewedNames, Struct.get("renewal"))), (one) =>
    one._tag === "Own" ? Result.succeed(one) : Result.fail(one),
  );
  return {
    ...rest,
    renewals: Array.map([...renewals, ...own], (one) => ({ ...one, lines: billedFor(one) })),
    renewalsForOthers: Array.map(others, (one) => ({ ...one, lines: billedFor(one) })),
    renewedServices,
    /** What is paid for the renewals that the promotion lowers, and what it takes off them. */
    lowered: loweredIn([...renewals, ...own, ...others]),
  };
});
export type PricedCart = Effect.Success<ReturnType<typeof cart>>;

/**
 * Prepares what an order renews. A change of a service that waits for payment
 * was priced for another period, and a renewal of a domain that is billed
 * already is billed by the order instead.
 */
export const prepare = Effect.fn("Renewals.prepare")(function* ({
  renewals,
  renewedServices,
}: Pick<PricedCart, "renewals" | "renewedServices">) {
  yield* Effect.forEach(renewedServices, ({ service }) => Upgrades.withdraw(service.id, "neverPaid"), {
    discard: true,
  });
  yield* keepPrices(renewedServices);
  yield* take(renewals);
});

/** Everything of some customers that goes on until somebody ends it. */
const keptBy = Effect.fnUntraced(function* (ids: ReadonlyArray<CustomerId>) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const customerId = { in: [...ids] };
  // What only waits for its panel to be deleted, or for that of the one that it is an add-on for, is not billed any more.
  const isEnding = { cancelRequests: { done: false, endsOn: { lte: today } } } as const;
  const isPaused = { billingPausedOn: { isNotNull: true } } as const;
  return {
    services: yield* Upgrades.asRenewed(
      yield* read.query.services.findMany({
        where: {
          customerId,
          status: { in: [...BilledServiceStatus.literals] },
          NOT: { OR: [isEnding, isPaused, { parent: { OR: [isEnding, isPaused] } }] },
        },
        with: { product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } }, ...withPlanned },
        orderBy: { id: "asc" },
      }),
    ),
    domains: yield* read.query.domains.findMany({
      where: { customerId, status: { in: [...LiveDomainStatus.literals] } },
      extras: withIncluded,
      with: { ...withBilled("any"), ...withPlanned },
      orderBy: { id: "asc" },
    }),
  };
});
const kept = Effect.flatMap(Account, ({ customer }) => keptBy([customer.id]));
type Kept = Effect.Success<typeof kept>;

const serviceLines = Effect.fnUntraced(function* (
  service: Upgrades.Renewed,
  buyer: Pricing.Buyer,
  periods: Array.NonEmptyReadonlyArray<Cycle.Period>,
) {
  // What waits for payment was priced for the period that ends now.
  yield* Upgrades.withdraw(service.id, "neverPaid");
  yield* withdrawAhead(service);
  const endsOn = yield* Services.lastDayOf(service);
  const end = Array.lastNonEmpty(periods).end;
  yield* Services.update(service.id, {
    nextInvoice: Predicate.isNull(endsOn) ? end : CalendarDate.min(end, CalendarDate.max(endsOn, periods[0].start)),
  });
  const open = yield* Invoices.uninvoiced({ serviceId: service.id }, service.nextDue, periods);
  const renewals = yield* pricedPeriods(service, buyer, open, endsOn);
  yield* keepPrices(renewals);
  return Array.map(renewals, Struct.get("line"));
});

/** The renewals of a domain for periods that are not invoiced yet. */
const domainRenewals = Effect.fnUntraced(function* (
  domain: Billed,
  extension: Pricing.OfferedExtension,
  buyer: Pricing.Buyer,
  periods: Array.NonEmptyReadonlyArray<Cycle.Period>,
) {
  const { id, name, nextDue, years } = domain;
  const taxed = (yield* Taxes.ofDomains)(name);
  const planned = (yield* plannedFor({ domainId: id })) ?? null;
  const last = Array.lastNonEmpty(periods);
  const priceOf = ({ start }: Cycle.Period) => termPrice(domain, planned, start);
  yield* Domains.update(id, { nextInvoice: last.end, recurringAmount: agreedFor(domain, planned, last.start) });
  const open = yield* Invoices.uninvoiced({ domainId: id }, nextDue, periods);
  const lines = yield* Effect.forEach(open, (period) =>
    domainLines(domain, extension, buyer, {
      amount: due(priceOf(period), buyer.terms, taxed),
      period,
      years,
    }),
  );
  return Array.flatten(lines);
});

/** How its customer likes to pay something. In which ways that can be done at all, the invoice finds out by itself. */
type Chosen = Omit<Payments.Wish, "ways">;

/** Lines for what is renewed, with the service or domain that they are about and how its customer likes to pay. */
interface Renewed {
  readonly about: DomainId | ServiceId;
  readonly wish: Chosen;
  readonly lines: ReadonlyArray<Invoices.Line>;
}

/** What goes on one invoice: what is renewed, and what else there is. */
interface Bill {
  readonly parts: ReadonlyArray<Renewed>;
  readonly beside: ReadonlyArray<Billables.Beside>;
}

/** The service that an invoice is about: for an add-on the one that it is for. */
const mainOf = ({ id, parentId }: Services.Service) => parentId ?? id;

/** What all of them agree on. */
const agreed = <A>(all: ReadonlyArray<A | null>): A | undefined => {
  const [one, ...others] = Array.dedupe(all);
  return others.length === 0 ? (one ?? undefined) : undefined;
};

/** Where everything on an invoice is paid in the same way, so is the invoice. Otherwise customers choose. */
const wayOf = (parts: ReadonlyArray<Renewed>) => {
  const wishes = Array.map(parts, Struct.get("wish"));
  return {
    gateway: agreed(Array.map(wishes, Struct.get("gateway"))),
    payMethodId: agreed(Array.map(wishes, Struct.get("payMethodId"))),
  };
};

/** Whether one of the IDs in a line is meant, whatever it is of. No two records have the same one. */
const namesOne = (line: Invoices.Line, isMeant: (id: string) => boolean) =>
  Array.some(Record.values<string, unknown>({ ...line }), (value) => Predicate.isString(value) && isMeant(value));

/** Bills the periods that are chosen of everything, for invoices that are still to be raised. */
const periodsBilled = Effect.fnUntraced(function* <E, R>(
  { domains, services }: Kept,
  choose: (repeated: Repeated) => Effect.Effect<ReadonlyArray<Cycle.Period>, E, R>,
) {
  const { customer } = yield* Account;
  const buyer = yield* Pricing.buyerOf(customer);
  const extensionOf = yield* extensionsOf(domains, buyer);

  const renewal = Effect.fnUntraced(function* <F, S>(
    about: DomainId | ServiceId,
    wish: Chosen,
    of: Option.Option<Repeated>,
    bill: (periods: Array.NonEmptyReadonlyArray<Cycle.Period>) => Effect.Effect<ReadonlyArray<Invoices.Line>, F, S>,
  ) {
    const periods = Option.isNone(of) ? [] : yield* choose(of.value);
    return {
      about,
      wish,
      lines: Array.isReadonlyArrayNonEmpty(periods) ? yield* bill(periods) : [],
    };
  });
  const parts: ReadonlyArray<Renewed> = [
    // Add-ons come after the service that they are for.
    ...(yield* Effect.forEach(Array.sort(services, Order.mapInput(Order.String, mainOf)), (service) =>
      Effect.flatMap(repeated(service), (of) =>
        renewal(mainOf(service), service, of, (periods) => serviceLines(service, buyer, periods)),
      ),
    )),
    ...(yield* Effect.forEach(domains, (domain) =>
      renewal(
        domain.id,
        { gateway: domain.gateway, payMethodId: null },
        Option.some(repeatedDomain(domain)),
        (periods) =>
          Effect.flatMap(extensionOf(domain), (extension) => domainRenewals(domain, extension, buyer, periods)),
      ),
    )),
  ];
  return Array.filter(parts, ({ lines }) => lines.length > 0);
});

/**
 * Invoices the periods that are chosen of everything and what else there is
 * to invoice: together, or each service with its add-ons and each domain by
 * itself, and what has just come from another account apart from the rest. The
 * customer is mailed the invoices if they are `announced`.
 */
const renew = Effect.fnUntraced(function* <E, R>(
  what: Kept,
  choose: (repeated: Repeated) => Effect.Effect<ReadonlyArray<Cycle.Period>, E, R>,
  others: ReadonlyArray<Billables.Beside>,
  announced: boolean,
) {
  const { customer } = yield* Account;
  const { settings, today } = yield* Office;
  const { separateInvoices } = yield* termsOf(customer);
  const all = yield* periodsBilled(what, choose);
  const isMoved = yield* Mergers.movedInto(customer.id);
  const bills = yield* Effect.forEach(
    [false, true],
    Effect.fnUntraced(function* (side) {
      const own = Array.filter(all, ({ about }) => isMoved(about) === side);
      const beside = Array.filter(others, ({ line }) => namesOne(line, isMoved) === side);
      const parted: ReadonlyArray<Bill> = separateInvoices
        ? [
            ...Array.map(Record.values(Array.groupBy(own, Struct.get("about"))), (parts) => ({ parts, beside: [] })),
            { parts: [], beside },
          ]
        : [{ parts: own, beside }];
      const found = Array.filter(parted, (one) => one.parts.length + one.beside.length > 0);
      if (!Array.isReadonlyArrayNonEmpty(found)) return [];
      const [next, ...more] = found;
      const waiting = yield* Billables.forNextInvoice((id) => isMoved(id) === side);
      return [{ ...next, beside: Array.appendAll(next.beside, waiting) }, ...more];
    }),
  );
  return yield* Effect.forEach(Array.flatten(bills), ({ beside, parts }) => {
    const lines = Array.flatMap(parts, Struct.get("lines"));
    // What is not paid for in advance has no day of its own.
    const days = [
      ...Array.map(beside, ({ terms }) => CalendarDate.addDays(today, terms.daysToPay)),
      ...Array.map(lines, ({ kind, period }) =>
        Predicate.isUndefined(period)
          ? CalendarDate.addDays(today, usualDays)
          : // A domain is lost if its renewal is late, so it can be due some days earlier.
            CalendarDate.addDays(
              period.start,
              Array.contains(["domain_renew", "domain_extra"], kind) ? -settings.domainsDueBefore : 0,
            ),
      ),
    ];
    return Invoices.raise({
      lines: [...lines, ...Array.map(beside, Struct.get("line"))],
      due: Array.reduce(days, days[0] ?? today, CalendarDate.min),
      owed: true,
      ...wayOf(parts),
      announce: announced && (lines.length > 0 || Array.some(beside, ({ terms }) => terms.notify)),
    });
  });
});

/** What of it is renewed without a word. */
const goingOn = Effect.map(kept, ({ domains, services }): Kept => ({
  services,
  // Who wants a domain back from redemption has to say so, as that costs much more.
  domains: Array.filter(domains, ({ autoRenew, status }) => autoRenew && (status === "active" || status === "grace")),
}));

/** Invoices everything of the customer that is to be renewed soon, and what else is planned for today. */
const invoiceToday = Effect.fnUntraced(function* (announced: boolean) {
  const { customer } = yield* Account;
  if (customer.status === "closed") return [];
  return yield* renew(
    yield* goingOn,
    periodsToday,
    [
      ...Array.map(yield* Metering.dueToday, (line) => ({ line, terms: Billables.usualTerms })),
      ...(yield* Billables.dueToday),
    ],
    announced,
  );
});

/** Invoices what is due today, and mails the invoices. */
export const invoice = invoiceToday(true).pipe(Effect.withSpan("Renewals.invoice"));

/** Invoices what is to be renewed soon of the services and domains that the customer has just taken over. */
export const invoiceTaken = Effect.fn("Renewals.invoiceTaken")(function* (
  taken: Pick<RenewalChoice, "domains" | "services">,
  announced: boolean,
) {
  const { domains, services } = yield* goingOn;
  yield* renew(
    {
      services: Array.filter(services, (service) => Array.contains(taken.services, mainOf(service))),
      domains: Array.filter(domains, ({ id }) => Array.contains(taken.domains, id)),
    },
    periodsToday,
    [],
    announced,
  );
});

/** Staff who ask for an invoice are told if there is none. */
const atLeastOne = (invoices: ReadonlyArray<Ledger.Invoice>) =>
  Array.isReadonlyArrayNonEmpty(invoices) ? Effect.void : Ledger.refuse("nothing_to_invoice");

/** What the daily work would invoice today, at once. Staff choose whether the customer is mailed the invoices. */
export const invoiceDue = Effect.fn("Renewals.invoiceDue")(function* ({ notify }: DueInvoicing) {
  yield* atLeastOne(yield* invoiceToday(notify));
});

/** Bills the next period of what is chosen, however far away it is, for an invoice that is still to be raised. */
export const billNext = Effect.fn("Renewals.billNext")(function* (chosen: Pick<RenewalChoice, "domains" | "services">) {
  const { domains, services } = yield* kept;
  const parts = yield* periodsBilled(
    {
      services: yield* Effect.forEach(chosen.services, (id) => among(services, id)),
      domains: yield* Effect.forEach(chosen.domains, (id) => among(domains, id)),
    },
    nextPeriod,
  );
  return { lines: Array.flatMap(parts, Struct.get("lines")), ...wayOf(parts) };
});

/** Invoices billable items of the account once, whatever is planned. */
const invoiceNow = Effect.fnUntraced(function* (billables: ReadonlyArray<BillableId>) {
  const items = Array.flatten(yield* Effect.forEach(billables, Billables.now));
  yield* atLeastOne(yield* renew({ services: [], domains: [] }, nextPeriod, items, true));
});

/**
 * Invoices billable items of any customers at once, with one invoice for each
 * customer. Answers what was refused, which is all of a customer or none.
 */
export const invoiceBillables = Effect.fn("Renewals.invoiceBillables")(function* (ids: ReadonlyArray<BillableId>) {
  const found = yield* inquiry(
    Database.use(({ read }) =>
      read.query.billables.findMany({
        where: { id: { in: [...ids] } },
        columns: { id: true, customerId: true, plan: true },
      }),
    ),
  );
  const [open, over] = Array.partition(found, (billable) =>
    billable.plan === null ? Result.fail(billable.id) : Result.succeed(billable),
  );
  const refused = yield* Effect.forEach(
    Record.toEntries(Array.groupBy(open, Struct.get("customerId"))),
    Effect.fnUntraced(function* ([customerId, theirs]) {
      const billables = Array.map(theirs, Struct.get("id"));
      const [why] = yield* Several.each([CustomerId.make(customerId)], (id) =>
        operation(withAccount(id)(invoiceNow(billables))),
      );
      return why === undefined ? [] : Array.map(billables, (id) => ({ ...why, id }));
    }),
    { concurrency: 4 },
  );
  return [...Array.map(over, (id) => ({ id, rule: "nothing_to_invoice" as const })), ...Array.flatten(refused)];
});

/**
 * Makes billable items of what staff bill while they work on something else,
 * and invoices them at once if they want it so. Otherwise they wait for the
 * next invoice, or for staff to decide.
 */
export const charge = Effect.fn("Renewals.charge")(function* (
  items: ReadonlyArray<Omit<BillableInput, "doneOn" | "note" | "plan">>,
  invoicing: Invoicing,
) {
  const plan: PlanInput = invoicing === "next" ? { _tag: "NextInvoice" } : { _tag: "Held" };
  const billables = yield* Effect.forEach(items, (item) => Billables.add({ ...item, doneOn: null, plan, note: "" }));
  if (invoicing === "now") yield* invoiceNow(billables);
  return billables;
});

/** The days from the one up to which a service is paid until another, as a line of an invoice. */
const daysUntil = Effect.fnUntraced(function* (id: ServiceId, day: CalendarDate.CalendarDate, buyer: Pricing.Buyer) {
  const { wording } = buyer;
  const service = yield* Services.serviceOf(id);
  yield* Services.requireChangeable(service);
  const { nextDue } = service;
  const renewed = yield* renewedOf(id);
  // The days follow those that are paid for, perhaps already with the plan that it is to get.
  const { anchorDay, custom, cycle, domain, productId, quantity, recurringAmount } =
    Predicate.isNotNull(renewed.changesOn) && Predicate.isNotNull(nextDue) && renewed.changesOn < nextDue
      ? renewed
      : service;
  const item = { custom, product: (yield* productOf({ productId }, buyer)) ?? null };
  const taxed = itemTaxable(item);
  const days = Option.flatMap(Option.fromNullishOr(nextDue), (paidUntil) =>
    Proration.until(due(recurringAmount, buyer.terms, taxed), cycle, paidUntil, anchorDay, day),
  );
  if (Option.isNone(days)) return yield* Ledger.refuse("due_day_out_of_reach");
  const { amount, period, shares } = days.value;
  const name = named(wording, wording.translate(itemName(item)), { domain, quantity });
  return {
    service,
    period,
    shares,
    line: {
      kind: "service",
      moves: true,
      serviceId: id,
      about: namedNow({ ...item, domain, quantity }),
      description: during(wording, name, period),
      amount,
      ...taxed,
      period,
      parts: Proration.explained(Proration.named(name, shares)),
    } satisfies Invoices.Line,
  };
});

const daysOfAll = Effect.fnUntraced(function* (id: ServiceId, { day, others }: Pick<DueDayMove, "day" | "others">) {
  const { customer } = yield* Account;
  const buyer = yield* Pricing.buyerOf(customer);
  const services = Array.dedupe([id, ...others]);
  return { buyer, moved: yield* Effect.forEach(services, (service) => daysUntil(service, day, buyer)) };
});

/** What it costs to have a service due on another day, and others with it. */
export const quoteDueDays = Effect.fn("Renewals.quoteDueDays")(function* (
  id: ServiceId,
  move: Pick<DueDayMove, "day" | "others">,
) {
  const { currency } = yield* Account;
  const { buyer, moved } = yield* daysOfAll(id, move);
  const { taxes, wording } = buyer;
  const lines = Array.map(moved, Struct.get("line"));
  const totals = yield* Assessing.totals(buyer, lines);
  const money = (amount: Amount.Amount): Money => ({ amount, currency: Struct.pick(currency, ["code", "decimals"]) });
  return {
    services: Array.flatMap(moved, ({ period, service, shares }) =>
      Array.map(shares, ({ amount, price, ...days }) => ({
        id: service.id,
        nextDue: period.start,
        share: { ...days, amount: money(amount), price: money(price) },
      })),
    ),
    subtotal: money(totals.subtotal),
    taxes: Tax.charges(totals, wording.translate),
    taxInclusive: taxes.inclusive,
    due: money(totals.total),
  } satisfies DueDayQuote;
});

/**
 * Has a service due on another day, and others with it. If the days until then are to be paid it holds from when they are,
 * and all of them are on one invoice. Otherwise it holds at once.
 */
export const moveDueDays = Effect.fn("Renewals.moveDueDays")(function* (id: ServiceId, move: DueDayMove) {
  const { day, isBilled } = move;
  const { moved } = yield* daysOfAll(id, move);
  yield* Effect.forEach(
    moved,
    Effect.fnUntraced(function* ({ service }) {
      yield* Upgrades.withdraw(service.id, "neverPaid");
      if (!isBilled) return yield* Services.revise(service, Services.dueOn(day));
      yield* Services.update(service.id, { nextInvoice: day });
      if (Predicate.isNotNull(service.nextInvoice)) yield* PlannedChanges.bring(service.id, service.nextInvoice, day);
      return yield* auditAccount({ _tag: "DueDayMoved", ...(yield* Services.reference(service)), due: day });
    }),
    { discard: true },
  );
  const lines = Array.map(moved, Struct.get("line"));
  if (!isBilled || !Array.isReadonlyArrayNonEmpty(lines)) return null;
  return yield* Invoices.raise({
    lines,
    due: Array.min(
      Array.map(lines, ({ period }) => period.start),
      Order.String,
    ),
    owed: true,
    announce: true,
  });
});

/** The services of the account whose due day can be moved together with that of one, which comes first. */
export const movable = Effect.fn("Renewals.movable")(function* (id: ServiceId) {
  const { read } = yield* Database;
  const first = yield* Services.serviceOf(id);
  yield* Services.requireChangeable(first);
  if (Predicate.isNull(first.nextDue)) return yield* Ledger.refuse("due_day_out_of_reach");
  const { currency, customer } = yield* Account;
  const { terms } = yield* Pricing.buyerOf(customer);
  const services = yield* read.query.services.findMany({
    where: { customerId: customer.id, status: "active", nextDue: { isNotNull: true } },
    with: { product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } } },
    orderBy: { nextDue: "asc", id: "asc" },
  });
  const found = yield* Effect.forEach(services, (service) =>
    Services.requireChangeable(service).pipe(
      Effect.as([service]),
      Effect.catchTag("Refused", () => Effect.succeed([])),
    ),
  );
  const [[own], others] = Array.partition(Array.flatten(found), (service) =>
    service.id === id ? Result.succeed(service) : Result.fail(service),
  );
  return Array.flatMap(own === undefined ? others : [own, ...others], (service): ReadonlyArray<Movable> => {
    const { anchorDay, cycle, nextDue, recurringAmount } = service;
    if (!Cycle.isRecurring(cycle) || Predicate.isNull(nextDue)) return [];
    return Option.match(Cycle.next(cycle, nextDue, anchorDay), {
      onNone: () => [],
      onSome: (latest) => [
        {
          ...serviceName(service),
          cycle,
          recurring: {
            amount: due(recurringAmount, terms, itemTaxable(service)),
            currency: Struct.pick(currency, ["code", "decimals"]),
          },
          nextDue,
          latest,
        },
      ],
    });
  });
});

/** What the customer keeps, when it is renewed next, and what that costs. */
export const upcoming = Effect.gen(function* () {
  const { read } = yield* Database;
  const { currency, customer } = yield* Account;
  const taxedAs = yield* Taxes.ofDomains;
  const { terms } = yield* Pricing.buyerOf(customer);
  const money = (amount: Amount.Amount): Money => ({ amount, currency: Struct.pick(currency, ["code", "decimals"]) });
  const { domains, services } = yield* kept;
  const owed = yield* read.query.invoiceItems.findMany({
    where: { ...Invoices.open, invoice: { ...Invoices.open.invoice, customerId: customer.id } },
    columns: { serviceId: true, domainId: true },
    with: { invoice: ofInvoice },
    orderBy: { invoiceId: "desc" },
  });
  const billables = yield* read.query.billables.findMany({
    where: { customerId: customer.id, plan: { isNotNull: true } },
    orderBy: { id: "asc" },
  });
  const unpaidFor = (id: DomainId | ServiceId) =>
    Option.getOrNull(
      Option.map(
        Array.findFirst(owed, ({ domainId, serviceId }) => domainId === id || serviceId === id),
        Struct.get("invoice"),
      ),
    );
  const next = (id: DomainId | ServiceId, begins: CalendarDate.CalendarDate, costs: Agreed, what: Taxable) => ({
    begins,
    price: money(due(costs, terms, what)),
    unpaid: unpaidFor(id),
  });
  return {
    services: Array.flatMap(services, (service) => {
      const { cycle, id, nextInvoice } = service;
      return Predicate.isNull(nextInvoice) || !Cycle.isRecurring(cycle)
        ? []
        : [
            {
              ...serviceName(service),
              cycle,
              ...next(id, nextInvoice, agreedFor(service, service.planned, nextInvoice), itemTaxable(service)),
            },
          ];
    }),
    domains: Array.map(domains, (domain) => ({
      ...Struct.pick(domain, ["id", "name", "years"]),
      ...next(
        domain.id,
        domain.nextInvoice,
        termPrice(domain, domain.planned, domain.nextInvoice),
        taxedAs(domain.name),
      ),
    })),
    billables: Array.flatMap(billables, ({ description, id, plan, worth }) =>
      plan === null ? [] : [{ id, description, worth, plan, cost: money(costOf(worth)) }],
    ),
  } satisfies UpcomingRenewals;
}).pipe(Effect.withSpan("Renewals.upcoming"));

/** The next invoice of some services of an account, for whoever sees what a change of them brings with it. */
export const nextOf = Effect.fn("Renewals.nextOf")(function* (ids: ReadonlyArray<ServiceId>) {
  const { services } = yield* upcoming;
  const issuedOn = yield* invoicedOn;
  return pipe(
    services,
    Array.filter(({ id, price }) => Array.contains(ids, id) && price.amount > 0),
    Array.map(({ begins, cycle, price, ...service }) => ({
      _tag: "Renewal" as const,
      service: Struct.pick(service, ["id", "product", "domain"]),
      day: issuedOn(renewedAs(cycle), begins),
      of: price,
    })),
  );
});

/** The day on which each of some customers gets the next invoice for what they keep. Who has nothing to renew is left out. */
export const nextInvoices = Effect.fn("Renewals.nextInvoices")(function* (ids: ReadonlyArray<CustomerId>) {
  const { domains, services } = yield* keptBy(ids);
  const dayFor = yield* invoiceDays(ids);
  const found = yield* Effect.forEach(
    ids,
    Effect.fnUntraced(function* (id) {
      const dayOf = dayFor(id);
      const coming = Array.sort(
        Array.flatMap(services, (service) => {
          const { customerId, cycle, nextInvoice } = service;
          return customerId !== id || Predicate.isNull(nextInvoice) || !Cycle.isRecurring(cycle)
            ? []
            : [{ service, on: dayOf(renewedAs(cycle), nextInvoice) }];
        }),
        Order.mapInput(Order.String, ({ on }: { readonly on: CalendarDate.CalendarDate }) => on),
      );
      // Until when a service is billed is asked only of those that come first.
      const first = yield* ofAccount(id)(
        Effect.findFirst(coming, ({ service }) =>
          Effect.map(
            repeated(service),
            Option.exists(({ limits, start }) => Predicate.isNotNull(start) && lastStart(limits, start) === start),
          ),
        ),
      );
      const days = [
        ...Array.fromOption(Option.map(first, ({ on }) => on)),
        ...pipe(
          domains,
          // Who wants a domain back from redemption has to say so.
          Array.filter(
            ({ autoRenew, customerId, status }) => customerId === id && autoRenew && status !== "redemption",
          ),
          Array.map(({ nextInvoice }) => dayOf("domains", nextInvoice)),
        ),
      ];
      return Array.isReadonlyArrayNonEmpty(days) ? [[id, Array.min(days, Order.String)] as const] : [];
    }),
  );
  return HashMap.fromIterable(Array.flatten(found));
});

/** What a line for a domain or one of its extras says, for another invoice. */
const again = (item: Invoices.Item): Option.Option<Invoices.Line> => {
  const { domainExtraId, domainId, kind } = item;
  const content = Invoices.contentOf(item);
  if (kind === "domain_renew" && Predicate.isNotNull(domainId)) return Option.some({ kind, domainId, ...content });
  return kind === "domain_extra" && Predicate.isNotNull(domainExtraId)
    ? Option.some({ kind, domainExtraId, ...content })
    : Option.none();
};

/** Brings a domain into a stage after its expiry. A renewal that is not paid yet is billed anew, with the fee of the stage. */
const enter = Effect.fnUntraced(function* (domain: Domains.Domain, term: LateTerm, buyer: Pricing.Buyer) {
  yield* Domains.update(domain.id, { status: term.stage });
  if (term.fee === 0) return;
  const { today } = yield* Office;
  const open = yield* Domains.unpaidRenewals(domain, "any");
  const lines = Array.getSomes(Array.map(open, again));
  if (Array.isReadonlyArrayEmpty(lines)) return;
  yield* Invoices.unbill(open, buyer.wording.messages.invoice.paidLate);
  yield* Invoices.raise({
    lines: [...lines, yield* lateLine(domain, term, buyer)],
    due: today,
    // Nobody shall be charged for a redemption without wanting it.
    owed: term.stage === "grace" && domain.autoRenew,
    announce: true,
  });
});

/** Has a domain that was not renewed come to the stage that its extension has for it now, or to its end. */
export const expire = Effect.fn("Renewals.expire")(function* (id: DomainId) {
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const domain = yield* Domains.domainFrom(id);
  const { expiresOn, status } = domain;
  if (!isLiveDomain(status) || Predicate.isNull(expiresOn) || Domains.awaitsRenewal(domain)) return;
  const buyer = yield* Pricing.buyerOf(customer);
  const late = yield* Domains.lateTerms(domain, yield* Pricing.findExtension(buyer, domain.extension));
  const stage = stageAfter(late, CalendarDate.daysUntil(expiresOn, today));
  if (Option.isNone(stage)) yield* Domains.ended(domain, "expired");
  else if (stage.value.stage !== status) yield* enter(domain, stage.value, buyer);
});
