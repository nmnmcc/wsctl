/** Customers who bring others and earn a share of what those pay. */
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { Array, DateTime, Effect, Equal, Option, pipe, Predicate, Struct } from "effect";

import type {
  AffiliateChange,
  AffiliateChoice,
  AffiliateEntry,
  AffiliateFigures,
  AffiliateFilter,
  AffiliateStanding,
  AffiliateTerms,
  Brought,
  BroughtEntry,
  BroughtFilter,
  CommissionEntry,
  CommissionFilter,
  CommissionPayout,
  CommissionPayouts,
  PayoutEntry,
  PayoutFilter,
  PayoutToCredit,
  ProductCommission,
  StaffAffiliateView,
  StaffCommissionEntry,
  TransferFile,
} from "#domain/Affiliates";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { restOf } from "#domain/Corrections";
import { type BankDetails, isIban } from "#domain/Electronic";
import { isRefused } from "#domain/Errors";
import type { AffiliateId, CommissionId, CustomerId, DomainId, InvoiceId } from "#domain/Ids";
import { convert, type Money } from "#domain/Money";
import { inDefault } from "#domain/OwnAmount";
import { oneMore, pageOf } from "#domain/Page";
import { endingOf, type PayoutAccount } from "#domain/Payouts";
import type { Named } from "#domain/Purchases";
import type { Settings } from "#domain/Settings";
import { type Span, usualSpans } from "#domain/Spans";
import * as Tax from "#domain/Tax";

import { Actor, asCustomer, byStaff, columns } from "./Actor.ts";
import { billedOf, policyOf } from "./Corrections.ts";
import * as Currencies from "./Currencies.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, matching, searchable, within } from "./database/Search.ts";
import * as Decisions from "./Decisions.ts";
import type { Transfer } from "./documents/Sepa.ts";
import { earnLater, mailCustomer } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import {
  Account,
  accountMoney,
  asked,
  auditAccount,
  first,
  inquiry,
  known,
  Office,
  operation,
  withAccount,
} from "./Operation.ts";
import * as OwnAccount from "./OwnAccount.ts";
import { aboutDomain, aboutNamed, aboutService } from "./Purchases.ts";
import { ofCustomer, ofInvoice, ofService } from "./Reference.ts";
import * as Tokens from "./security/Tokens.ts";
import * as SelfBilling from "./SelfBilling.ts";
import * as Several from "./Several.ts";
import { affiliateLink } from "./Site.ts";

/** A code that nobody can guess. */
export const newCode = Tokens.text(10, Tokens.lettersAndDigits);

/** Takes the account into the affiliate programme, with a code that nobody can guess unless they choose one. */
export const join = Effect.fn("Affiliates.join")(function* (chosen?: AffiliateChoice) {
  const writer = yield* Writer;
  const { currency, customer } = yield* Account;
  const { settings } = yield* Office;
  if (!settings.affiliates) return yield* Ledger.refuse("affiliates_disabled");
  if (!settings.affiliatesJoin && asCustomer(yield* Actor)) return yield* Ledger.refuse("affiliates_invited");
  const code = chosen?.code ?? (yield* newCode);
  const gift = yield* Currencies.local(settings.affiliatesGift, currency);
  const { id } = yield* known(
    first(
      writer
        .insert(tables.affiliates)
        .values({ customerId: customer.id, code, gift })
        .returning({ id: tables.affiliates.id }),
    ),
  );
  yield* auditAccount({ _tag: "AffiliateJoined" });
  return id;
});

/** Has the link of the affiliate end with another code. Whoever follows the old one was brought by nobody. */
export const rename = Effect.fn("Affiliates.rename")(function* ({ code }: AffiliateChoice) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { affiliates } = tables;
  const { code: before, id } = yield* asked(
    writer.query.affiliates.findFirst({ where: { customerId: customer.id }, columns: { id: true, code: true } }),
  );
  if (code === before) return;
  yield* writer.update(affiliates).set({ code }).where(eq(affiliates.id, id));
  yield* auditAccount({ _tag: "AffiliateCodeChanged", from: before, to: code });
});

/** The affiliate whose link led to an order, unless whoever orders owns that account as well. */
export const referrerOf = Effect.fn("Affiliates.referrerOf")(function* (code: string | null) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  if (!settings.affiliates || Predicate.isNull(code)) return undefined;
  return yield* read.query.affiliates.findFirst({
    where: { code, stoppedOn: { isNull: true }, customer: { ownerId: { ne: customer.ownerId } } },
  });
});

/** What came with an order. */
interface Ordered {
  readonly services: ReadonlyArray<Pick<typeof tables.services.$inferSelect, "id" | "parentId">>;
  readonly domains: ReadonlyArray<DomainId>;
}

/**
 * Notes who has brought what is ordered: the affiliate whose link led to it, if one did, and for what is added to a
 * service whoever has brought that.
 */
export const refer = Effect.fn("Affiliates.refer")(function* (
  affiliateId: AffiliateId | undefined,
  { domains, services }: Ordered,
) {
  const writer = yield* Writer;
  const { now: createdAt } = yield* Office;
  const { referrals } = tables;
  const record = (rows: ReadonlyArray<typeof referrals.$inferInsert>) =>
    Array.isReadonlyArrayNonEmpty(rows)
      ? writer.insert(referrals).values(Array.map(rows, (row) => ({ ...row, createdAt })))
      : Effect.void;
  if (affiliateId !== undefined) {
    yield* record([
      ...Array.flatMap(services, ({ id: serviceId, parentId }) =>
        parentId === null ? [{ affiliateId, serviceId }] : [],
      ),
      ...Array.map(domains, (domainId) => ({ affiliateId, domainId })),
    ]);
  }
  const parents = yield* writer.query.referrals.findMany({
    where: { serviceId: { in: Array.flatMap(services, ({ parentId }) => Array.fromNullishOr(parentId)) } },
  });
  yield* record(
    Array.flatMap(services, ({ id: serviceId, parentId }) =>
      Array.flatMap(parents, (parent) =>
        parent.serviceId === parentId ? [{ affiliateId: parent.affiliateId, serviceId }] : [],
      ),
    ),
  );
});

/** What was agreed with an affiliate and holds on a day, if anything was. */
const agreedOn = (day: CalendarDate.CalendarDate) =>
  ({ terms: { where: { startsOn: { lte: day } }, orderBy: { startsOn: "desc" }, limit: 1 } }) as const;
interface Agreeing {
  readonly terms: ReadonlyArray<Pick<typeof tables.affiliateTerms.$inferSelect, "commission" | "recurring">>;
}
const agreedWith = ({ terms: [agreed] }: Agreeing): AffiliateTerms | null =>
  agreed === undefined || agreed.commission === null
    ? null
    : { commission: agreed.commission, recurring: agreed.recurring };

/** What affiliates earn in general. */
const usualTerms = (settings: Pick<Settings, "commission" | "commissionRenews">): AffiliateTerms => ({
  commission: settings.commission,
  recurring: settings.commissionRenews,
});
/** What was agreed with an affiliate, or else what affiliates earn in general. */
const termsOf = (affiliate: Agreeing, settings: Parameters<typeof usualTerms>[0]): AffiliateTerms =>
  agreedWith(affiliate) ?? usualTerms(settings);

/**
 * What an affiliate earns with a product, or nothing. What was agreed with them
 * comes first, then what is said of the product, and then what holds in general.
 */
const termsFor = (
  affiliate: Agreeing,
  product: { readonly commission: ProductCommission | null } | null,
  settings: Parameters<typeof termsOf>[1],
): AffiliateTerms | null => {
  const own = agreedWith(affiliate) === null ? (product?.commission ?? null) : null;
  if (own === null) return termsOf(affiliate, settings);
  return own._tag === "None" ? null : Struct.pick(own, ["commission", "recurring"]);
};

/** Whether a line of an invoice is for something that was brought. */
const isFor =
  ({ _tag, id }: Brought) =>
  (item: Pick<typeof tables.invoiceItems.$inferSelect, "domainId" | "serviceId">): boolean =>
    (_tag === "Service" ? item.serviceId : item.domainId) === id;

/** The same where the database is asked. */
const isForReferral = sql`(${tables.invoiceItems.serviceId} = ${tables.referrals.serviceId}
  or ${tables.invoiceItems.domainId} = ${tables.referrals.domainId})`;

const referralOf = ({ _tag, id }: Brought) =>
  _tag === "Service" ? eq(tables.referrals.serviceId, id) : eq(tables.referrals.domainId, id);

/**
 * Gives the affiliate who brought a service or a domain the commission on what
 * is left of its lines on a paid invoice without their taxes, in the currency
 * of the affiliate. Renewals earn only if that was agreed, or the settings or
 * the product say so. A plugin may have it otherwise.
 */
const give = Effect.fnUntraced(function* (invoice: Ledger.Invoice, brought: Brought) {
  const lines = pipe(
    billedOf(invoice),
    Array.filter(isFor(brought)),
    Array.map((item) => Tax.partOf(item, restOf(item))),
  );
  const price = Amount.sumAll(Array.map(lines, Struct.get("amount")));
  const writer = yield* Writer;
  const { customer, currency } = yield* Account;
  const { settings, today } = yield* Office;
  const referral = yield* writer.query.referrals.findFirst({
    where: brought._tag === "Service" ? { serviceId: brought.id } : { domainId: brought.id },
    with: {
      affiliate: { with: { customer: { with: { money: true } }, ...agreedOn(today) } },
      commissions: true,
      service: {
        columns: { parentId: true, productId: true },
        with: { product: { columns: { commission: true } } },
      },
    },
  });
  if (!settings.affiliates || price <= 0 || referral === undefined) return;
  const { affiliate, commissions, service } = referral;
  // They may have taken over what they brought, and nobody earns by paying.
  if (affiliate.stoppedOn !== null || affiliate.customer.ownerId === customer.ownerId) return;
  const isAddon = Predicate.isNotNullish(service?.parentId);
  const earnsNothing =
    brought._tag === "Domain" ? settings.domainCommission?._tag === "None" : isAddon && !settings.commissionAddons;
  if (earnsNothing) return;
  const terms = termsFor(
    affiliate,
    brought._tag === "Domain" ? { commission: settings.domainCommission } : (service?.product ?? null),
    settings,
  );
  // Where the payment was taken back, this one is the first.
  const others = Array.filter(
    commissions,
    ({ invoiceId, maturesOn }) => invoiceId !== invoice.id && maturesOn !== null,
  );
  const isRenewal = referral.renews || Array.isReadonlyArrayNonEmpty(others);
  const commission = terms === null || (isRenewal && !terms.recurring) ? null : terms.commission;
  const own = affiliate.customer.money;
  const paid = convert(Tax.compute(policyOf(invoice), lines).subtotal, currency, own);
  const usual = commission === null ? Amount.zero : yield* Currencies.charge(commission, paid, own);
  const ask = yield* Decisions.asking("Commission", { ...Decisions.concernedOf(customer), currency: own.code });
  const decided = yield* ask({
    affiliate: affiliate.id,
    brought,
    isAddon,
    product: service?.productId ?? null,
    isRenewal,
    paid,
    earned: usual,
  });
  const earned = Option.match(decided, { onNone: () => usual, onSome: ({ answer }) => answer.earned });
  if (Option.isSome(decided)) {
    const { answer, by } = decided.value;
    yield* Decisions.record(
      [
        {
          by,
          reason: answer.reason,
          decision: { _tag: "Commission", usual, decided: earned },
          invoiceId: invoice.id,
          ...(brought._tag === "Service" ? { serviceId: brought.id } : { domainId: brought.id }),
        },
      ],
      own.code,
    );
  }
  if (earned <= 0) return;
  const maturesOn = CalendarDate.addDays(today, settings.commissionMaturesAfter);
  const values = {
    earned,
    // What was decided is no share of a price.
    ...(Option.isNone(decided) && commission?._tag === "Share"
      ? { price, rate: commission.rate }
      : { price: null, rate: null }),
  };
  yield* (
    writer
      .insert(tables.commissions)
      .values({ ...values, affiliateId: affiliate.id, referralId: referral.id, invoiceId: invoice.id, maturesOn })
      // An invoice that is paid for the second time earns nothing more. If the first payment was none, the waiting begins now.
      .onConflictDoUpdate({
        target: [tables.commissions.referralId, tables.commissions.invoiceId],
        set: { ...values, maturesOn: sql`coalesce(${tables.commissions.maturesOn}, ${maturesOn})` },
      })
  );
});

/** The same at once, or a little later if whoever decides about it does not answer. The payment counts in any case. */
export const earn = Effect.fn("Affiliates.earn")((invoice: Ledger.Invoice, brought: Brought) =>
  give(invoice, brought).pipe(
    Effect.catchIf(
      (error) => isRefused(error) && error.rule === "decision_failed",
      () => earnLater({ invoiceId: invoice.id, brought }),
    ),
  ),
);

/** Gives a commission about which nobody could decide when its invoice was paid, unless the payment was taken back since. */
export const earnNow = Effect.fn("Affiliates.earnNow")(function* ({
  brought,
  invoiceId,
}: {
  readonly brought: Brought;
  readonly invoiceId: InvoiceId;
}) {
  const { read } = yield* Database;
  const found = yield* read.query.invoices.findFirst({ where: { id: invoiceId }, columns: { customerId: true } });
  if (found === undefined) return;
  yield* withAccount(found.customerId)(
    Effect.gen(function* () {
      const invoice = yield* Ledger.invoiceOf(invoiceId);
      if (invoice.status === "paid") yield* give(invoice, brought);
    }),
  );
}, operation);

/** Takes back what a service or a domain has earned with an invoice, as its payment turned out to be none. */
export const forfeit = Effect.fn("Affiliates.forfeit")(function* (
  { id }: Pick<Ledger.Invoice, "id">,
  brought: Brought,
) {
  const writer = yield* Writer;
  const { commissions, referrals } = tables;
  const own = writer.select({ id: referrals.id }).from(referrals).where(referralOf(brought));
  yield* writer
    .update(commissions)
    .set({ maturesOn: null })
    .where(and(eq(commissions.invoiceId, id), inArray(commissions.referralId, own)));
});

/** The affiliate that another customer is. */
export const asAffiliate = Effect.fn("Affiliates.asAffiliate")(function* (customerId: CustomerId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  if (!settings.affiliates) return yield* Ledger.refuse("affiliates_disabled");
  if (customerId === customer.id) return yield* Ledger.refuse("affiliate_is_customer");
  const affiliate = yield* read.query.affiliates.findFirst({
    where: { customerId },
    columns: { id: true },
    with: { customer: { columns: { name: true } } },
  });
  return affiliate === undefined
    ? yield* Ledger.refuse("affiliate_unknown")
    : { id: affiliate.id, name: affiliate.customer.name };
});

/**
 * Says who has brought what came with an order: one affiliate, or nobody.
 * Others lose what they have earned with it; if it was paid out already, their
 * next commissions make up for it. Answers what the affiliate did not have.
 */
export const attribute = Effect.fn("Affiliates.attribute")(function* (
  brought: ReadonlyArray<Brought>,
  affiliateId: AffiliateId | null,
) {
  const writer = yield* Writer;
  const { referrals } = tables;
  if (!Array.isReadonlyArrayNonEmpty(brought)) return [];
  yield* writer
    .delete(referrals)
    .where(
      and(
        or(...Array.map(brought, referralOf)),
        affiliateId === null ? undefined : ne(referrals.affiliateId, affiliateId),
      ),
    );
  if (affiliateId === null) return [];
  const { now: createdAt } = yield* Office;
  const added = yield* writer
    .insert(referrals)
    .values(
      Array.map(brought, ({ _tag, id }) => ({
        affiliateId,
        createdAt,
        ...(_tag === "Service" ? { serviceId: id } : { domainId: id }),
      })),
    )
    .onConflictDoNothing()
    .returning(Struct.pick(referrals, ["domainId", "serviceId"]));
  return Array.filter(brought, ({ id }) => Array.some(added, (one) => one.serviceId === id || one.domainId === id));
});

/** What affiliates have earned and got, as far as it was not taken back, for the queries that list them. */
const sums = (today: CalendarDate.CalendarDate) => {
  const { affiliateVisits, commissions, domains, payoutRequests, payouts, referrals, services } = tables;
  const totalOf = ({ amount }: typeof commissions | typeof payoutRequests | typeof payouts, from: SQL) =>
    sql`(select coalesce(sum(${amount}), 0) ${from})`.mapWith(amount);
  const earned = ({ id }: typeof tables.affiliates, until: SQL) =>
    totalOf(
      commissions,
      sql`from ${commissions} where ${commissions.affiliateId} = ${id} and not ${commissions.reversed} and ${until}`,
    );
  const matured = (affiliate: typeof tables.affiliates) => earned(affiliate, lte(commissions.maturesOn, today));
  const maturing = (affiliate: typeof tables.affiliates) => earned(affiliate, gt(commissions.maturesOn, today));
  // Nobody gets anything for joining alone, so that waits until they have earned something too.
  return {
    matured: (affiliate: typeof tables.affiliates) =>
      sql`(${matured(affiliate)} + ${affiliate.carried}
        + case when ${matured(affiliate)} > 0 then ${affiliate.gift} else 0 end)`.mapWith(affiliate.gift),
    maturing: (affiliate: typeof tables.affiliates) =>
      sql`(${maturing(affiliate)} + case when ${matured(affiliate)} > 0 then 0 else ${affiliate.gift} end)`.mapWith(
        affiliate.gift,
      ),
    paidOut: ({ id }: typeof tables.affiliates) =>
      totalOf(payouts, sql`from ${payouts} where ${payouts.affiliateId} = ${id}`),
    /** What waits to be sent to their bank account. */
    requested: ({ customerId }: typeof tables.affiliates) =>
      totalOf(
        payoutRequests,
        sql`from ${payoutRequests} where ${payoutRequests.customerId} = ${customerId}
          and ${payoutRequests.source} = 'commission' and ${payoutRequests.outcome} is null`,
      ),
    customers: ({ id }: typeof tables.affiliates) =>
      sql`(select count(distinct coalesce(${services.customerId}, ${domains.customerId})) from ${referrals}
        left join ${services} on ${services.id} = ${referrals.serviceId}
        left join ${domains} on ${domains.id} = ${referrals.domainId}
        where ${referrals.affiliateId} = ${id})`.mapWith(Number),
    visitors: ({ id }: typeof tables.affiliates) =>
      sql`(select coalesce(sum(${affiliateVisits.visitors}), 0) from ${affiliateVisits}
        where ${affiliateVisits.affiliateId} = ${id})`.mapWith(affiliateVisits.visitors),
  };
};

/** What can be paid out to an affiliate now, where the database is asked for it. */
const payableIn = (affiliate: typeof tables.affiliates, today: CalendarDate.CalendarDate) => {
  const { matured, paidOut, requested } = sums(today);
  return sql`(${matured(affiliate)} - ${paidOut(affiliate)} - ${requested(affiliate)})`;
};

/** Whether an affiliate can be paid as much as the operator pays at least, in the currency of their account. */
const stands = Effect.gen(function* () {
  const { settings, today } = yield* Office;
  const { customers } = tables;
  const least = yield* Effect.forEach(yield* Currencies.list, (currency) =>
    Effect.map(
      Currencies.local(settings.minimumPayout, currency),
      (amount) => sql`(${currency.code}, ${amount}::bigint)`,
    ),
  );
  return (affiliate: typeof tables.affiliates, standing: AffiliateStanding): SQL => {
    const payable = payableIn(affiliate, today);
    const hasReached = sql`(${payable} > 0 and ${payable} >= (select least.amount from ${customers}
      join (values ${sql.join(least, sql`, `)}) as least (code, amount) on least.code = ${customers.currency}
      where ${customers.id} = ${affiliate.customerId}))`;
    return standing === "reached" ? hasReached : sql`not ${hasReached}`;
  };
});

const select = Effect.fnUntraced(function* ({
  id,
  ...filter
}: AffiliateFilter & { readonly id?: AffiliateId; readonly customerId?: CustomerId }) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { before, customerId, search, standing } = filter;
  const has = yield* stands;
  return yield* read.query.affiliates.findMany({
    where: {
      AND: [
        { id: given(id) },
        { id: after(before) },
        { RAW: (affiliate) => given(standing === undefined ? undefined : has(affiliate, standing)) },
      ],
      customerId: given(customerId),
      OR: [
        { RAW: (affiliate) => given(matching(search, searchable.affiliate(affiliate))) },
        { customer: { RAW: (customer) => given(matching(search, searchable.customer(customer))) } },
      ],
    },
    with: {
      customer: { ...ofCustomer, columns: { ...ofCustomer.columns, address: true, payoutAccount: true } },
      ...agreedOn(today),
    },
    extras: sums(today),
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
});
type Found = Effect.Success<ReturnType<typeof select>>[number];

/** What can be paid out now. Negative if commission was taken back after it was paid out. */
const payableOf = ({ matured, paidOut, requested }: Pick<Found, "matured" | "paidOut" | "requested">) =>
  Amount.subtract(matured, Amount.sum(paidOut, requested));

/** Whether an affiliate can have commission sent to a bank account. */
export const isSentToBank = (
  affiliate: Pick<typeof tables.affiliates.$inferSelect, "toBank"> | undefined,
  { commissionToBank }: Pick<Settings, "commissionToBank">,
): boolean => affiliate?.toBank ?? commissionToBank;

/** Whether a transfer between two accounts is one of SEPA. */
const isSepa = (from: string, to: string, currency: Pick<Money["currency"], "code">) =>
  currency.code === "EUR" && isIban(from) && isIban(to);

const entryOf = (
  { customer: { address, money: currency, payoutAccount, ...customer }, ...affiliate }: Found,
  settings: Pick<Settings, "commissionToBank">,
  own: BankDetails | null,
  taxesOf: Effect.Success<typeof SelfBilling.taxing>,
): AffiliateEntry => ({
  ...Struct.pick(affiliate, ["id", "code", "customers", "stoppedOn", "visitors"]),
  customer,
  payable: { amount: payableOf(affiliate), currency },
  maturing: { amount: affiliate.maturing, currency },
  paidOut: { amount: affiliate.paidOut, currency },
  gift: { amount: affiliate.gift, currency },
  carried: { amount: affiliate.carried, currency },
  account:
    payoutAccount === null || !isSentToBank(affiliate, settings)
      ? null
      : { ...endingOf(payoutAccount), isSepa: isSepa(own?.id ?? "", payoutAccount.number, currency) },
  taxes: taxesOf({ address, billing: affiliate.billing }),
});

/** The affiliates that match, the newest first. */
export const staffList = Effect.fn("Affiliates.staffList")(function* (filter: AffiliateFilter) {
  const { settings } = yield* Office;
  const own = yield* OwnAccount.paying(settings);
  const taxesOf = yield* SelfBilling.taxing;
  return pageOf(
    Array.map(yield* select(filter), (found) => entryOf(found, settings, own, taxesOf)),
    filter,
  );
});

/** What all of them have earned, in each currency, and how many can be paid. */
export const figures = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const { affiliates, commissions, customers, invoiceItems, invoices, payouts, referrals } = tables;
  const year = CalendarDate.startOfYear(today);
  const has = yield* stands;
  const currencies = Array.map(yield* Currencies.list, Struct.pick(["code", "decimals"]));
  const total = (value: SQL) => sql`coalesce(sum(${value}), 0)`.mapWith(payouts.amount);
  const earned = yield* read
    .select({
      code: customers.currency,
      // Whoever is in the minus makes up for it with what comes, and takes nothing from the others.
      payable: total(sql`greatest(${payableIn(affiliates, today)}, 0)`),
      maturing: total(sums(today).maturing(affiliates)),
      paidOut: total(sql`(select sum(${payouts.amount}) from ${payouts}
        where ${payouts.affiliateId} = ${affiliates.id} and ${payouts.paidOn} >= ${year})`),
    })
    .from(affiliates)
    .innerJoin(customers, eq(customers.id, affiliates.customerId))
    .groupBy(customers.currency);
  const brought = yield* read
    .select({
      code: customers.currency,
      amount: total(sql`${invoiceItems.amount} - ${invoiceItems.credited}`),
    })
    .from(commissions)
    .innerJoin(referrals, eq(referrals.id, commissions.referralId))
    .innerJoin(
      invoiceItems,
      and(eq(invoiceItems.invoiceId, commissions.invoiceId), isForReferral, eq(invoiceItems.standing, "billed")),
    )
    .innerJoin(invoices, eq(invoices.id, commissions.invoiceId))
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(isNotNull(commissions.maturesOn), gte(invoices.paidOn, year)))
    .groupBy(customers.currency);
  const all = yield* read.$count(affiliates);
  const reached = yield* read.$count(affiliates, has(affiliates, "reached"));
  const { code, decimals } = yield* Currencies.standard;
  return {
    isOn: settings.affiliates,
    commission: settings.commission,
    minimum: { amount: inDefault(settings.minimumPayout), currency: { code, decimals } },
    counts: { all, reached, below: all - reached },
    money: Array.flatMap(currencies, (currency) => {
      const theirs = Array.findFirst(earned, (sum) => sum.code === currency.code);
      const from = Array.findFirst(brought, (sum) => sum.code === currency.code);
      if (Option.isNone(theirs) && Option.isNone(from)) return [];
      const money = (amount: Amount.Amount): Money => ({ amount, currency });
      const { maturing, paidOut, payable } = Option.getOrElse(theirs, () => ({
        payable: Amount.zero,
        maturing: Amount.zero,
        paidOut: Amount.zero,
      }));
      return [
        {
          payable: money(payable),
          maturing: money(maturing),
          paidOut: money(paidOut),
          brought: money(Option.match(from, { onNone: () => Amount.zero, onSome: Struct.get("amount") })),
        },
      ];
    }),
  } satisfies AffiliateFigures;
}).pipe(Effect.withSpan("Affiliates.figures"));

/** So many days on which more can be paid out are shown beforehand. */
const shownDays = 3;

/** An affiliate as staff see them. */
export const staffView = Effect.fn("Affiliates.staffView")(function* (id: AffiliateId) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const { commissions } = tables;
  const affiliate = yield* asked(first(select({ id })));
  const { maturesOn } = commissions;
  const ahead = yield* read
    .select({
      on: sql`${maturesOn}`.mapWith(maturesOn),
      amount: sql`sum(${commissions.amount})`.mapWith(commissions.amount),
    })
    .from(commissions)
    .where(and(eq(commissions.affiliateId, id), eq(commissions.reversed, false), gt(maturesOn, today)))
    .groupBy(maturesOn)
    .orderBy(maturesOn)
    .limit(shownDays);
  const planned = yield* read.query.affiliateTerms.findMany({
    where: { affiliateId: id, startsOn: { gt: today } },
    orderBy: { startsOn: "asc" },
  });
  return {
    ...entryOf(affiliate, settings, yield* OwnAccount.paying(settings), yield* SelfBilling.taxing),
    billing: affiliate.billing,
    ...termsOf(affiliate, settings),
    link: yield* affiliateLink(affiliate.code),
    isAgreed: agreedWith(affiliate) !== null,
    planned: Array.map(planned, (terms) => ({ startsOn: terms.startsOn, terms: agreedWith({ terms: [terms] }) })),
    usual: usualTerms(settings),
    toBank: affiliate.toBank,
    ahead: Array.map(ahead, ({ amount, on }, index) => ({
      on,
      amount: {
        // What they got for joining comes with the first commission.
        amount: index === 0 && affiliate.matured === affiliate.carried ? Amount.sum(amount, affiliate.gift) : amount,
        currency: affiliate.customer.money,
      },
    })),
    createdAt: affiliate.createdAt,
  } satisfies StaffAffiliateView;
});

/** The least that the account can have paid out. */
export const minimumNow = Effect.gen(function* () {
  const { currency } = yield* Account;
  const { settings } = yield* Office;
  return yield* Currencies.local(settings.minimumPayout, currency);
});

/** The account as an affiliate, if it is one. */
export const current = Effect.gen(function* () {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const affiliate = yield* first(select({ customerId: customer.id }));
  if (affiliate === undefined) return undefined;
  const entry = entryOf(affiliate, settings, yield* OwnAccount.paying(settings), yield* SelfBilling.taxing);
  return { ...entry, billing: affiliate.billing };
});

/**
 * What the account earns on a day with a product, or with those of which nothing is said, and whether it can have that
 * sent to a bank account. It need not be an affiliate yet.
 */
export const termsOn = Effect.fn("Affiliates.termsOn")(function* (day: CalendarDate.CalendarDate) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const found = yield* read.query.affiliates.findFirst({
    where: { customerId: customer.id },
    columns: { toBank: true },
    with: agreedOn(day),
  });
  const agreeing: Agreeing = found ?? { terms: [] };
  return {
    usual: termsOf(agreeing, settings),
    withProduct: (product: { readonly commission: ProductCommission | null }) => termsFor(agreeing, product, settings),
    toBank: isSentToBank(found, settings),
  };
});

const ofBroughtDomain = { columns: { id: true, name: true, extension: true } } as const;

const selectCommissions = Effect.fnUntraced(function* (
  affiliate: { readonly id?: AffiliateId; readonly customerId?: CustomerId },
  { before }: CommissionFilter,
  limit?: number,
) {
  const { read } = yield* Database;
  const { invoiceItems, referrals } = tables;
  const found = yield* read.query.commissions.findMany({
    where: { id: after(before), affiliate: { id: given(affiliate.id), customerId: given(affiliate.customerId) } },
    with: {
      affiliate: { columns: {}, with: { customer: ofCustomer } },
      invoice: { ...ofInvoice, with: { customer: ofCustomer } },
      referral: {
        columns: {},
        with: { service: { columns: { id: true } }, domain: ofBroughtDomain },
      },
    },
    extras: {
      /** What was paid for, which may be something else by now. */
      about: (commission) =>
        sql<Named | null>`(select ${invoiceItems.about} from ${invoiceItems}
          join ${referrals} on ${isForReferral}
          where ${referrals.id} = ${commission.referralId} and ${invoiceItems.invoiceId} = ${commission.invoiceId}
          order by ${invoiceItems.id} limit 1)`,
      isRenewal: (commission) => sql<boolean>`exists (select from ${tables.commissions} as earlier
        where earlier.referral_id = ${commission.referralId} and earlier.id < ${commission.id})`,
      /** What is left of its lines, or what they were at first if they do not tell any more what they were for. */
      rest: (commission) =>
        sql`(select coalesce(sum(${invoiceItems.amount} - ${invoiceItems.credited}), ${commission.price}, 0)
          from ${invoiceItems} join ${referrals} on ${isForReferral}
          where ${referrals.id} = ${commission.referralId} and ${invoiceItems.invoiceId} = ${commission.invoiceId}
            and ${invoiceItems.standing} = 'billed')`.mapWith(invoiceItems.amount),
    },
    orderBy: { id: "desc" },
    ...(limit === undefined ? {} : { limit }),
  });
  return Array.map(found, ({ affiliate: { customer }, amount, invoice, referral, ...commission }) => {
    const { domain, service } = referral;
    const { about } = commission;
    const { money: currency, ...payer } = invoice.customer;
    const entry: CommissionEntry = {
      id: commission.id,
      maturesOn: amount > 0 ? commission.maturesOn : null,
      ...Struct.pick(commission, ["isRenewal", "rate", "reversed", "createdAt"]),
      sold:
        domain !== null
          ? { _tag: "Domain", extension: domain.extension }
          : Predicate.isNotNullish(about)
            ? { _tag: "Product", name: about.product }
            : null,
      paid: { amount: commission.maturesOn === null ? Amount.zero : commission.rest, currency },
      amount: { amount, currency: customer.money },
    };
    const details: StaffCommissionEntry = {
      ...entry,
      purchase:
        domain !== null ? aboutDomain(domain) : service === null || about === null ? null : aboutNamed(service, about),
      invoice: Struct.omit(invoice, ["customer"]),
      customer: payer,
    };
    return { entry, details };
  });
});

/** What the account has earned, the latest first. */
export const commissionList = Effect.fn("Affiliates.commissionList")(function* (filter: CommissionFilter) {
  const { customer } = yield* Account;
  const found = yield* selectCommissions({ customerId: customer.id }, filter, oneMore(filter));
  return pageOf(Array.map(found, Struct.get("entry")), filter);
});

/** All that the account has ever earned, the latest first. */
export const allCommissions = Effect.gen(function* () {
  const { customer } = yield* Account;
  return Array.map(yield* selectCommissions({ customerId: customer.id }, {}), Struct.get("entry"));
}).pipe(Effect.withSpan("Affiliates.allCommissions"));

/** What an affiliate has earned, and from whom, the latest first. */
export const staffCommissionList = Effect.fn("Affiliates.staffCommissionList")(function* (
  id: AffiliateId,
  filter: CommissionFilter,
) {
  return pageOf(Array.map(yield* selectCommissions({ id }, filter, oneMore(filter)), Struct.get("details")), filter);
});

const selectPayouts = Effect.fnUntraced(function* (
  affiliate: { readonly id?: AffiliateId; readonly customerId?: CustomerId },
  { before, limit }: PayoutFilter,
) {
  const { read } = yield* Database;
  const found = yield* read.query.payouts.findMany({
    where: { id: after(before), affiliate: { id: given(affiliate.id), customerId: given(affiliate.customerId) } },
    with: {
      affiliate: { columns: {}, with: { customer: ofCustomer } },
      bill: { columns: { number: true, charges: true } },
    },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  return pageOf(
    Array.map(found, ({ affiliate: { customer }, amount, bill, id, paidOn, reference }): PayoutEntry => ({
      id,
      amount: { amount, currency: customer.money },
      bill: bill && {
        number: bill.number,
        total: { amount: Amount.sum(amount, Tax.taxesOf(bill)), currency: customer.money },
      },
      reference,
      paidOn,
    })),
    { limit },
  );
});

/** What the account got as an affiliate, the latest first. */
export const payoutList = Effect.fn("Affiliates.payoutList")(function* (filter: PayoutFilter) {
  const { customer } = yield* Account;
  return yield* selectPayouts({ customerId: customer.id }, filter);
});

/** What an affiliate got, the latest first. */
export const staffPayoutList = Effect.fn("Affiliates.staffPayoutList")((id: AffiliateId, filter: PayoutFilter) =>
  selectPayouts({ id }, filter),
);

/** What was bought through an affiliate, the latest first, and what it has brought them. */
export const brought = Effect.fn("Affiliates.brought")(function* (id: AffiliateId, { before, limit }: BroughtFilter) {
  const { read } = yield* Database;
  const { commissions } = tables;
  const found = yield* read.query.referrals.findMany({
    where: { id: after(before), affiliateId: id },
    with: {
      affiliate: { columns: {}, with: { customer: ofCustomer } },
      service: {
        columns: { ...ofService.columns, ordered: true, quantity: true },
        with: { ...ofService.with, customer: ofCustomer },
      },
      domain: { ...ofBroughtDomain, with: { customer: ofCustomer } },
    },
    extras: {
      payments: (referral) =>
        sql`(select count(*) from ${commissions} where ${commissions.referralId} = ${referral.id}
          and ${commissions.amount} > 0)`.mapWith(Number),
      commission: (referral) =>
        sql`(select coalesce(sum(${commissions.amount}), 0) from ${commissions}
          where ${commissions.referralId} = ${referral.id} and not ${commissions.reversed})`.mapWith(
          commissions.amount,
        ),
    },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  return pageOf(
    Array.map(
      found,
      ({ affiliate, commission, createdAt, domain, id: referralId, payments, service }): BroughtEntry => ({
        id: referralId,
        bought:
          service !== null
            ? {
                customer: Struct.omit(service.customer, ["money"]),
                purchase: service.ordered === null ? aboutService(service) : aboutNamed(service, service.ordered),
              }
            : domain !== null
              ? { customer: Struct.omit(domain.customer, ["money"]), purchase: aboutDomain(domain) }
              : null,
        payments,
        commission: { amount: commission, currency: affiliate.customer.money },
        createdAt,
      }),
    ),
    { limit },
  );
});

/** Counts someone who has followed the link of an affiliate: once a day for each of them, and only while there is a programme. */
export const visit = Effect.fn("Affiliates.visit")(function* (code: string) {
  const { read } = yield* Database;
  const { ip } = columns(yield* Actor);
  const { id, stoppedOn } = yield* asked(
    Effect.orDie(read.query.affiliates.findFirst({ where: { code }, columns: { id: true, stoppedOn: true } })),
  );
  const { settings } = yield* inquiry(Office);
  if (
    !settings.affiliates ||
    stoppedOn !== null ||
    !(yield* Limits.isFirst(["affiliate", id, Limits.visitorOf(ip)], "1 day"))
  )
    return;
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { today } = yield* Office;
      const { affiliateVisits } = tables;
      yield* writer
        .insert(affiliateVisits)
        .values({ affiliateId: id, month: CalendarDate.startOfMonth(today), visitors: 1 })
        .onConflictDoUpdate({
          target: [affiliateVisits.affiliateId, affiliateVisits.month],
          set: { visitors: sql`${affiliateVisits.visitors} + 1` },
        });
    }),
  );
});

/** Runs an effect on the locked account of an affiliate. */
export const withAffiliate =
  (id: AffiliateId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { customerId } = yield* asked(
        writer.query.affiliates.findFirst({ where: { id }, columns: { customerId: true } }),
      );
      return yield* withAccount(customerId)(effect);
    });

/** Runs an effect on the locked account of the affiliate who earned a commission. */
export const withEarnerOf =
  (id: CommissionId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { affiliateId } = yield* asked(
        writer.query.commissions.findFirst({ where: { id }, columns: { affiliateId: true } }),
      );
      return yield* withAffiliate(affiliateId)(effect);
    });

/**
 * Agrees with an affiliate on what they earn from a day on, whatever was to begin later. Without terms, it is what all
 * others earn. Answers whether that is news.
 */
const agree = Effect.fnUntraced(function* (
  affiliateId: AffiliateId,
  { startsOn, terms }: Pick<AffiliateChange, "startsOn" | "terms">,
) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { affiliateTerms } = tables;
  if (CalendarDate.isBefore(startsOn, today)) return yield* Ledger.refuse("terms_too_early");
  // The latest one is all that counts from that day on, unless it only begins after it.
  const latest = yield* writer.query.affiliateTerms.findFirst({
    where: { affiliateId },
    orderBy: { startsOn: "desc" },
  });
  const isKnown =
    latest === undefined
      ? terms === null
      : !CalendarDate.isBefore(startsOn, latest.startsOn) && Equal.equals(agreedWith({ terms: [latest] }), terms);
  if (isKnown) return false;
  yield* writer
    .delete(affiliateTerms)
    .where(and(eq(affiliateTerms.affiliateId, affiliateId), gte(affiliateTerms.startsOn, startsOn)));
  yield* writer
    .insert(affiliateTerms)
    .values({ affiliateId, startsOn, ...(terms ?? { commission: null, recurring: false }) });
  return true;
});

/** Changes what an affiliate has with the operator: the code of the link, what they earn, and how they can get it. */
export const change = Effect.fn("Affiliates.change")(function* ({ code, notify, toBank, ...agreed }: AffiliateChange) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { affiliates } = tables;
  yield* rename({ code });
  const affiliate = yield* asked(writer.query.affiliates.findFirst({ where: { customerId: customer.id } }));
  const isNews = yield* agree(affiliate.id, agreed);
  yield* writer.update(affiliates).set({ toBank }).where(eq(affiliates.id, affiliate.id));
  if (isNews || toBank !== affiliate.toBank)
    yield* auditAccount({ _tag: "RecordSaved", record: "affiliate", name: code });
  if (isNews && notify)
    yield* mailCustomer(customer.id, {
      _tag: "AffiliateTerms",
      affiliateId: affiliate.id,
      startsOn: agreed.startsOn,
    });
});

/** Stops an affiliate, or has them go on. What they have earned before stays theirs, unless staff take it back. */
export const turn = Effect.fn("Affiliates.turn")(function* (id: AffiliateId, enabled: boolean) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { affiliates } = tables;
  const { stoppedOn } = yield* asked(
    writer.query.affiliates.findFirst({ where: { id }, columns: { stoppedOn: true } }),
  );
  if (enabled === (stoppedOn === null)) return;
  yield* writer
    .update(affiliates)
    .set({ stoppedOn: enabled ? null : today })
    .where(eq(affiliates.id, id));
  yield* auditAccount({ _tag: enabled ? "AffiliateResumed" : "AffiliateStopped" });
});

/** Lets the affiliate have a commission at once, also one that staff have taken back. */
export const approve = Effect.fn("Affiliates.approve")(function* (id: CommissionId) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { commissions } = tables;
  const commission = yield* asked(writer.query.commissions.findFirst({ where: { id } }));
  const { amount, maturesOn } = commission;
  if (amount <= 0 || maturesOn === null) return yield* Ledger.refuse("commission_worthless");
  yield* writer
    .update(commissions)
    .set({ maturesOn: CalendarDate.min(maturesOn, today), reversed: false })
    .where(eq(commissions.id, id));
  return yield* auditAccount({ _tag: "CommissionApproved", amount: yield* accountMoney(amount) });
});

/** Takes a commission back. If it was paid out already, the next ones make up for it. */
export const reverse = Effect.fn("Affiliates.reverse")(function* (id: CommissionId) {
  const writer = yield* Writer;
  const { commissions } = tables;
  const { amount } = yield* asked(
    first(
      writer
        .update(commissions)
        .set({ reversed: true })
        .where(eq(commissions.id, id))
        .returning({ amount: commissions.amount }),
    ),
  );
  yield* auditAccount({ _tag: "CommissionReversed", amount: yield* accountMoney(amount) });
});

/** What the account can have paid out as an affiliate. */
export const payableNow = Effect.gen(function* () {
  const { customer } = yield* Account;
  const affiliate = yield* asked(first(select({ customerId: customer.id })));
  return { affiliate, isStopped: affiliate.stoppedOn !== null, payable: payableOf(affiliate) };
});

/**
 * Books what the affiliate of the account gets of their commission, and writes the invoice about it if they get one.
 * Answers what they get with the taxes that they charge.
 */
const book = Effect.fnUntraced(function* ({
  amount,
  ...paid
}: Pick<typeof tables.payouts.$inferInsert, "amount" | "paidOn" | "reference">) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { affiliate, payable } = yield* payableNow;
  if (amount > payable) return yield* Ledger.refuse("payout_exceeds_commission");
  const { id: payoutId } = yield* known(
    first(
      writer
        .insert(tables.payouts)
        .values({ ...paid, affiliateId: affiliate.id, amount, createdAt: now })
        .returning({ id: tables.payouts.id }),
    ),
  );
  const due = yield* SelfBilling.issue(affiliate, payoutId, amount);
  return { payoutId, isBilled: due.isBilled, money: yield* accountMoney(due.total) };
});

/** Pays what the account has earned as an affiliate into its credit, or a part of it. Only staff pay out less than the minimum. */
export const payOut = Effect.fn("Affiliates.payOut")(function* (part?: PayoutToCredit) {
  const actor = yield* Actor;
  const { today } = yield* Office;
  const { customer } = yield* Account;
  const { isStopped, payable } = yield* payableNow;
  const isByStaff = byStaff(actor);
  if (isStopped && !isByStaff) return yield* Ledger.refuse("affiliate_stopped");
  const minimum = isByStaff ? Amount.zero : yield* minimumNow;
  const wanted = part?.amount ?? payable;
  if (wanted <= 0 || wanted < minimum) return yield* Ledger.refuse("payout_below_minimum");
  const { money: amount, payoutId } = yield* book({ amount: wanted, paidOn: today });
  yield* Ledger.grant(amount.amount, { _tag: "Commission" });
  yield* mailCustomer(customer.id, { _tag: "CommissionPaid", amount, payoutId });
  return yield* auditAccount({ _tag: "CommissionPaid", amount });
});

/** Whether something has happened within some days, as the clocks of the operator count them. */
export const during = (span: Span) =>
  Effect.map(
    Office,
    ({ settings }) =>
      ({ createdAt }: { readonly createdAt: SQLWrapper }) =>
        within(createdAt, { ...span, zone: DateTime.zoneToString(settings.timeZone) }),
  );

/** The affiliates who were not told yet what the last month has brought, as far as it has brought anything. */
export const untold = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  if (!settings.affiliates || !settings.affiliatesTold) return [];
  const span = usualSpans(today).last_month;
  const isThen = yield* during(span);
  const { affiliates, commissions, customers, payouts, referrals } = tables;
  const has = (table: typeof commissions | typeof payouts | typeof referrals, condition?: SQL) =>
    sql`exists (select from ${table} where ${and(eq(table.affiliateId, affiliates.id), isThen(table), condition)})`;
  return yield* read
    .select({ id: affiliates.id, customerId: affiliates.customerId })
    .from(affiliates)
    .innerJoin(customers, and(eq(customers.id, affiliates.customerId), ne(customers.status, "closed")))
    .where(
      and(
        isNull(affiliates.stoppedOn),
        or(isNull(affiliates.toldUntil), lt(affiliates.toldUntil, span.until)),
        or(
          has(referrals),
          has(commissions, and(eq(commissions.reversed, false), gt(commissions.amount, Amount.zero))),
          has(payouts),
        ),
      ),
    );
}).pipe(Effect.withSpan("Affiliates.untold"));

/** Tells the affiliate of the account what the last month has brought. */
export const tellMonth = Effect.fn("Affiliates.tellMonth")(function* (id: AffiliateId) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const { affiliates } = tables;
  const span = usualSpans(today).last_month;
  yield* writer.update(affiliates).set({ toldUntil: span.until }).where(eq(affiliates.id, id));
  yield* mailCustomer(customer.id, { _tag: "AffiliateMonthly", affiliateId: id, span });
});

/** What was ordered through an affiliate in some days, and earned and paid out, beside what they have now. */
export const figuresOf = Effect.fn("Affiliates.figuresOf")(function* (id: AffiliateId, span: Span) {
  const { read } = yield* Database;
  const isThen = yield* during(span);
  const { commissions, payouts, referrals } = tables;
  const affiliate = yield* asked(first(select({ id })));
  const { customer, maturing } = affiliate;
  const currency = customer.money;
  const totalOf = ({ amount }: typeof commissions | typeof payouts) => sql`coalesce(sum(${amount}), 0)`.mapWith(amount);
  const earned = yield* known(
    first(
      read
        .select({ amount: totalOf(commissions) })
        .from(commissions)
        .where(and(eq(commissions.affiliateId, id), eq(commissions.reversed, false), isThen(commissions))),
    ),
  );
  const paidOut = yield* known(
    first(
      read
        .select({ amount: totalOf(payouts) })
        .from(payouts)
        .where(and(eq(payouts.affiliateId, id), isThen(payouts))),
    ),
  );
  return {
    referred: yield* read.$count(referrals, and(eq(referrals.affiliateId, id), isThen(referrals))),
    earned: { ...earned, currency },
    paidOut: { ...paidOut, currency },
    payable: { amount: payableOf(affiliate), currency },
    maturing: { amount: maturing, currency },
  };
});

/**
 * Notes what staff have paid to the affiliate of the account by themselves, and tells whoever got it on the account that
 * they have named, or gets an invoice about it.
 */
export const note = Effect.fn("Affiliates.note")(function* (
  { amount, paidOn, reference }: Pick<CommissionPayout, "amount"> & Pick<CommissionPayouts, "paidOn" | "reference">,
  account: PayoutAccount | null,
) {
  const { customer } = yield* Account;
  yield* Ledger.notAhead(paidOn);
  const { isBilled, money, payoutId } = yield* book({ amount, paidOn, reference });
  if (account !== null || isBilled) {
    yield* mailCustomer(customer.id, {
      _tag: "PayoutSent",
      amount: money,
      account: account && endingOf(account),
      reference,
      payoutId,
    });
  }
  return yield* auditAccount({ _tag: "CommissionSettled", amount: money, reference });
});

/** Pays the affiliate of the account in one way or another. */
const pay = Effect.fn("Affiliates.pay")(function* (
  { amount, way }: Omit<CommissionPayout, "id">,
  { paidOn, reference }: Pick<CommissionPayouts, "paidOn" | "reference">,
) {
  if (way === "credit") return yield* payOut({ amount });
  const { customer } = yield* Account;
  const { payoutAccount } = customer;
  if (way === "bank" && payoutAccount === null) return yield* Ledger.refuse("payout_without_account");
  return yield* note({ amount, paidOn, reference }, way === "bank" ? payoutAccount : null);
});

/** Pays several affiliates at once, and answers who was refused. */
export const paySeveral = Effect.fn("Affiliates.paySeveral")(function* ({ payouts, ...paid }: CommissionPayouts) {
  const refused = yield* Several.each(payouts, ({ id, ...payout }) => operation(withAffiliate(id)(pay(payout, paid))));
  return Array.map(refused, ({ id: { id }, ...refusal }) => ({ id, ...refusal }));
});

/**
 * What some affiliates are to have sent to their accounts, with the taxes that they charge. It is no more than they can
 * have paid out now.
 */
export const transfers = Effect.fn("Affiliates.transfers")(function* ({
  affiliates: ids,
  amounts,
}: Pick<TransferFile, "affiliates" | "amounts">) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const found = yield* read.query.affiliates.findMany({
    where: { id: { in: [...ids] } },
    with: { customer: { columns: { address: true, payoutAccount: true }, with: { money: true } } },
    extras: sums(today),
  });
  const dueFor = yield* SelfBilling.dueFor;
  return yield* Effect.forEach(
    Array.zip(ids, amounts),
    Effect.fnUntraced(function* ([id, amount]) {
      const { customer, ...affiliate } = yield* asked(
        Effect.succeed(Option.getOrUndefined(Array.findFirst(found, (one) => one.id === id))),
      );
      const { address, money: currency, payoutAccount: account } = customer;
      if (account === null) return yield* Ledger.refuse("payout_without_account");
      if (amount > payableOf(affiliate)) return yield* Ledger.refuse("payout_exceeds_commission");
      const due = dueFor({ address, billing: affiliate.billing }, amount);
      return { account, amount: { amount: due, currency } } satisfies Transfer;
    }),
  );
});
