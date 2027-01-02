/** What a cart costs, as whoever wants it reads that: what is paid now, what is paid again and again, and all of a year. */
import { Array, Effect, Option, Order, pipe, Predicate, Record, Result, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Cart } from "#domain/Cart";
import type { WithdrawalRule } from "#domain/ContractWithdrawals";
import * as Cycle from "#domain/Cycle";
import { agree, type Agreed, due } from "#domain/Discount";
import { type Reason, reasonOf, type Refused } from "#domain/Errors";
import type { ProductId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import type { CartQuote } from "#domain/Store";
import * as Tax from "#domain/Tax";
import { isGiven } from "#domain/TemporaryAddress";
import { counted } from "#localization/Counted";

import * as BundlePrices from "./BundlePrices.ts";
import type * as CartPricing from "./CartPricing.ts";
import * as CustomFields from "./CustomFields.ts";
import * as Invoices from "./Invoices.ts";
import { Office, ofAccount } from "./Operation.ts";
import * as Orders from "./Orders.ts";
import * as Payments from "./Payments.ts";
import * as Pricing from "./Pricing.ts";
import * as RegistryFields from "./RegistryFields.ts";
import type * as Renewals from "./Renewals.ts";
import * as Ways from "./Ways.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";

type Line = CartQuote["renewals"][number]["lines"][number];
type ProductLine = CartQuote["products"][number]["lines"][number];
type DomainLine = CartQuote["domains"][number]["lines"][number];

/** What of a price is due, and what the promotion takes off it. */
interface Cost {
  readonly price: Amount.Amount;
  readonly off: Amount.Amount;
}

/** What comes again and again of something that is ordered. Its renewals are counted from 1. */
interface Returning {
  readonly months: number;
  /** The last renewal, or none if it goes on until somebody ends it. */
  readonly last: number | null;
  readonly startOf: (renewal: number) => CalendarDate.CalendarDate;
  /** Whether it begins later by a time that only a registry knows. */
  readonly isLater: boolean;
  readonly costOf: (renewal: number) => Cost;
  /** The renewals from which on it may cost something else than before. */
  readonly changes: ReadonlyArray<number>;
}

/** Something that is ordered, with its lines before what a promotion or a bundle takes off. What returns of it is what the first line is for. */
interface Entry<L extends Line = Line> extends Tax.Taxable {
  readonly lines: ReadonlyArray<L>;
  readonly off: Amount.Amount;
  /** What tells the bundle that takes it off from others in the cart, if that is no promotion. */
  readonly bundle: string | null;
  readonly returning: Returning | null;
}

/** So many services that are all alike, each of them an add-on if it is said which one. */
const serviceEntry = (
  addonId: ProductId | null,
  service: Pricing.PricedService,
  count: number,
  buyer: Pricing.Buyer,
  domains: ReadonlyArray<Pricing.PricedDomain>,
  today: CalendarDate.CalendarDate,
): Entry<ProductLine> => {
  const { anchorDay, cycle, domain, fees, firstDiscount, labels, lines, period, product, quantity, reduction } =
    service;
  const { terms, wording } = buyer;
  const bundle = reduction?.bundle ?? null;
  const isBundled = bundle !== null;
  const { format, messages, translate } = wording;
  const name = translate(product.name);
  const all = (amount: Amount.Amount) => Amount.times(amount, count);
  // A domain that comes with it has a line of its own.
  const isElsewhere = domain !== null && !Array.some(domains, ({ item }) => item.name === domain);
  const begins = period?.end ?? today;
  const isRenewed = Cycle.isRecurring(cycle) && product.periods !== 1;
  const last = product.periods === null ? null : product.periods - (period === undefined ? 0 : 1);
  /** What is paid once or never says how long it lasts, if it ends by itself. */
  const lasts =
    product.termDays === null
      ? messages.vocabulary.cycle[cycle]
      : format.span({ from: today, until: CalendarDate.addDays(today, product.termDays) });
  return {
    lines: Array.flatMap(lines, ({ amount, kind }) =>
      // What is off is told of by itself.
      kind === "promo" || amount < 0
        ? []
        : kind === "setup"
          ? [
              {
                addonId,
                name: messages.invoice.setupFee(name),
                details: [],
                cycle: "onetime",
                amount: all(amount),
                isBundled,
              },
            ]
          : [
              {
                addonId,
                cycle,
                name: counted(wording, name, quantity * count),
                details: [
                  ...(isElsewhere ? [format.host(domain)] : []),
                  period === undefined ? lasts : format.period(period),
                  ...labels,
                ],
                amount: all(amount),
                isBundled,
              },
            ],
    ),
    off: all(firstDiscount),
    bundle,
    ...Struct.pick(product, ["taxable", "taxClassId"]),
    returning: isRenewed
      ? {
          months: Cycle.monthsOf(cycle),
          last,
          startOf: (renewal) => Cycle.after(cycle, begins, renewal - 1, Cycle.anchorFrom(begins, anchorDay)),
          isLater: false,
          costOf: (renewal) => {
            const off = reduction === null ? Amount.zero : Pricing.offRenewalBy(reduction, renewal);
            const price = due(agree(fees.price), terms, product);
            const lowered = due(agree(Amount.subtract(fees.price, off)), terms, product);
            return { price: all(price), off: all(Amount.subtract(price, lowered)) };
          },
          changes: [
            ...(Predicate.isNullish(reduction?.renewals) ? [] : [reduction.renewals + 1]),
            ...(last === null ? [] : [last + 1]),
          ],
        }
      : null,
  };
};

/** A domain, and each of its extras. */
const domainEntries = (
  {
    decided,
    extras,
    firstAmount,
    firstDiscount,
    inclusion,
    item,
    line,
    period,
    recurringAmount,
    reduction,
  }: Pricing.PricedDomain,
  { terms, wording }: Pricing.Buyer,
): ReadonlyArray<Entry<DomainLine>> => {
  const { format, messages } = wording;
  const taxed = Struct.pick(line, ["taxable", "taxClassId"]);
  const host = format.host(item.name);
  const bundle = reduction?.bundle ?? null;
  const every = (yearly: Agreed, times: number): Returning => ({
    months: 12 * item.years,
    last: null,
    startOf: (renewal) => CalendarDate.addYears(period.start, item.years * renewal),
    isLater: item.kind === "transfer",
    costOf: () => ({ price: Amount.times(due(yearly, terms, line), times), off: Amount.zero }),
    changes: [],
  });
  return [
    {
      lines: [
        {
          extra: null,
          name: host,
          details: [
            messages.invoice.forYears[item.kind](format.count(item.years)),
            ...(inclusion === null
              ? []
              : [
                  messages.invoice.includedWith(wording.translate(inclusion.product.name)),
                  messages.vocabulary.inclusionTerm[inclusion.lasts],
                ]),
            ...(decided === null ? [] : [wording.translate(decided.reason)]),
          ],
          amount: Amount.sum(firstAmount, firstDiscount),
          isBundled: bundle !== null,
        },
      ],
      off: firstDiscount,
      bundle,
      ...taxed,
      returning: inclusion?.lasts === "always" ? null : every(recurringAmount, 1),
    },
    ...Array.map(extras, ({ discount, extra, line: { amount }, recurringAmount: yearly }) => ({
      lines: [
        {
          extra,
          name: messages.vocabulary.domainExtra[extra],
          details: [host],
          amount: Amount.sum(amount, discount),
          isBundled: Array.some(reduction?.extras ?? [], (one) => one.extra === extra),
        },
      ],
      off: discount,
      bundle,
      ...taxed,
      returning: every(yearly, item.years),
    })),
  ];
};

/** What is renewed with the order. When that is due again is no matter of the order. */
const renewedEntry = ({
  amount,
  description,
  taxable,
  taxClassId,
}: Pick<Invoices.Content, "amount" | "description" | "taxClassId" | "taxable">): Entry => ({
  lines: [{ name: description, details: [], amount }],
  off: Amount.zero,
  bundle: null,
  taxable,
  taxClassId,
  returning: null,
});

/** A domain that is renewed, and what is paid together with it. A promotion is for the first of these. */
const renewedEntries = ({
  lines,
  off,
}: {
  readonly lines: ReadonlyArray<Parameters<typeof renewedEntry>[0]>;
  readonly off: Amount.Amount;
}): ReadonlyArray<Entry> =>
  Array.map(lines, (line, index) => (index === 0 ? { ...renewedEntry(line), off } : renewedEntry(line)));

const linesOf = <L extends Line>(entries: ReadonlyArray<Entry<L>>): ReadonlyArray<L> =>
  Array.flatMap(entries, ({ lines }) => lines);

/** What is due with some renewals that come on the same day. */
const chargedFor = (costs: ReadonlyArray<Cost & Tax.Taxable>): ReadonlyArray<Tax.Line> =>
  Array.map(costs, ({ off, price, taxable, taxClassId }) => ({
    amount: Amount.subtract(price, off),
    taxable,
    taxClassId,
  }));

/** What is paid again and again, from when on and until when, each time for everything that is renewed together. */
const laterOf = (entries: ReadonlyArray<Entry>, policy: Tax.Policy): CartQuote["later"] =>
  pipe(
    Array.flatMap(entries, ({ returning, taxable, taxClassId }) =>
      returning === null ? [] : [{ ...returning, taxable, taxClassId }],
    ),
    Array.groupBy(({ isLater, months, startOf }) => `${months} ${isLater} ${startOf(1)}`),
    Record.values,
    Array.flatMap((together) => {
      const [{ isLater, months, startOf }] = together;
      const totalAt = (renewal: number) =>
        Tax.estimate(
          policy,
          chargedFor(
            Array.flatMap(together, ({ costOf, last, taxable, taxClassId }) =>
              last !== null && renewal > last ? [] : [{ ...costOf(renewal), taxable, taxClassId }],
            ),
          ),
        );
      const steps = pipe(
        [1, ...Array.flatMap(together, Struct.get("changes"))],
        Array.sortBy(Order.Number),
        Array.map((renewal) => ({ renewal, ...totalAt(renewal) })),
        Array.dedupeAdjacentWith((one, other) => one.total === other.total),
      );
      return Array.flatMap(steps, ({ isEstimate, renewal, total: amount }, index) =>
        amount === 0
          ? []
          : [
              {
                months,
                from: isLater ? null : startOf(renewal),
                until: pipe(
                  Array.get(steps, index + 1),
                  Option.map((following) => startOf(following.renewal - 1)),
                  Option.getOrNull,
                ),
                amount,
                isEstimate,
              },
            ],
      );
    }),
    Array.sortBy(
      Order.mapInput(Order.Number, ({ months }) => months),
      Order.mapInput(Order.String, ({ from }) => from ?? "9999"),
    ),
  );

/** All that is paid for the periods that begin within a year, and when. */
const yearOf = (
  entries: ReadonlyArray<Entry>,
  { adjustments, taxes, totals }: Pick<Renewals.QuotedCart, "adjustments" | "taxes" | "totals">,
  { taxes: policy, wording }: Pricing.Buyer,
  today: CalendarDate.CalendarDate,
): CartQuote["year"] => {
  const end = CalendarDate.addYears(today, 1);
  const renewals = Array.flatMap(entries, ({ returning, taxable, taxClassId }, entry) =>
    returning === null
      ? []
      : Array.unfold(1, (renewal: number) => {
          const day = returning.startOf(renewal);
          return day >= end || (returning.last !== null && renewal > returning.last)
            ? Option.none()
            : Option.some([{ entry, day, taxable, taxClassId, ...returning.costOf(renewal) }, renewal + 1] as const);
        }),
  );
  const later = pipe(
    renewals,
    Array.groupBy(Struct.get("day")),
    Record.values,
    Array.map((together) => {
      const sums = Tax.estimate(policy, chargedFor(together));
      return {
        day: together[0].day,
        ...Struct.pick(sums, ["isEstimate", "total"]),
        taxes: Tax.charges(sums, wording.translate),
      };
    }),
    Array.sortBy(Order.mapInput(Order.String, ({ day }) => day)),
  );
  const payments = [{ day: today, ...Struct.pick(totals, ["isEstimate", "total"]), taxes }, ...later];
  const offLater = Amount.sumAll(Array.map(renewals, Struct.get("off")));
  return {
    items: [
      ...Array.flatMap(entries, ({ lines }, entry) => {
        const again = Array.filter(renewals, (one) => one.entry === entry);
        return Array.map(lines, ({ amount, name }, line) => ({
          name,
          amount: line === 0 ? Amount.sumAll([amount, ...Array.map(again, Struct.get("price"))]) : amount,
        }));
      }),
      ...Array.map(adjustments, ({ amount, reason }) => ({ name: wording.translate(reason), amount })),
    ],
    off: Amount.sumAll([offLater, ...Array.map(entries, Struct.get("off"))]),
    taxes: pipe(
      Array.flatMap(payments, Struct.get("taxes")),
      Array.groupBy(({ name, rate }) => `${rate} ${name}`),
      Record.values,
      Array.map((same) => ({
        ...same[0],
        base: Amount.sumAll(Array.map(same, Struct.get("base"))),
        amount: Amount.sumAll(Array.map(same, Struct.get("amount"))),
      })),
    ),
    total: Amount.sumAll(Array.map(payments, Struct.get("total"))),
    isEstimate: Array.some(payments, Struct.get("isEstimate")),
    payments: Array.match(
      Array.filter(payments, ({ total }) => total > 0),
      {
        onEmpty: () => [],
        onNonEmpty: (paid) =>
          Array.map(
            Array.groupWith(paid, (one, other) => one.total === other.total),
            (alike) => ({
              from: alike[0].day,
              until: Array.lastNonEmpty(alike).day,
              count: alike.length,
              each: alike[0].total,
              isEstimate: Array.some(alike, Struct.get("isEstimate")),
            }),
          ),
      },
    ),
  };
};

/** Does it with whatever can be ordered. */
const wherePriced = <A, B, E, R>(
  each: ReadonlyArray<Result.Result<A, Refused>>,
  work: (priced: A) => Effect.Effect<B, E, R>,
) =>
  Effect.forEach(each, (one): Effect.Effect<Result.Result<B, Reason>, E, R> =>
    Result.match(one, {
      onFailure: (refused) => Effect.succeed(Result.fail(reasonOf(refused))),
      onSuccess: (priced) => Effect.map(work(priced), (done) => Result.succeed(done)),
    }),
  );

/** What a cart costs whoever wants it, as far as it can be ordered. */
export const quoteOf = Effect.fn("CartQuotes.quoteOf")(function* (
  wanted: CartPricing.WantedCart & Pick<Cart, "renewedNames">,
  cart: Renewals.QuotedCart,
  buyer: Pricing.Buyer,
  currency: Currency,
  taxId: CartQuote["taxId"],
  /** Whether whoever asks may know of the credit of the account. */
  seesCredit: boolean,
  /** The rule by which the buyer can withdraw from the contract, if there is one. */
  rule: WithdrawalRule | null,
) {
  const { settings, today } = yield* Office;
  const { renewals, renewedNames, renewedServices, taxes, taxInclusive, totals } = cart;
  const promotion = Result.getOrUndefined(cart.promotion);
  const pricedDomains = Array.getSuccesses(cart.domains);
  const products = yield* wherePriced(cart.products, (item) =>
    Effect.map(CustomFields.askedFields({ _tag: "Product", productId: item.product.id }, "first"), (fields) => {
      const addons = Record.values(Array.groupBy(item.addons, ({ product }) => product.id));
      return {
        item,
        fields,
        entries: [
          serviceEntry(null, item, item.services, buyer, pricedDomains, today),
          ...Array.map(addons, (same) =>
            serviceEntry(same[0].product.id, same[0], item.services * same.length, buyer, pricedDomains, today),
          ),
        ],
      };
    }),
  );
  const domains = yield* wherePriced(cart.domains, (domain) =>
    Effect.map(RegistryFields.askedAt(domain.tld), (fields) => ({
      domain,
      fields,
      entries: domainEntries(domain, buyer),
    })),
  );
  const renewedDomains = Array.map(renewals, ({ domain, ...rest }) => ({ domain, entries: renewedEntries(rest) }));
  const goingOn = Array.map(renewedServices, ({ line, service }) => ({ service, entries: [renewedEntry(line)] }));
  const named = Array.map(renewedNames, ({ offered, renewal }) => ({
    offered,
    renewal: Result.mapBoth(renewal, {
      onFailure: reasonOf,
      onSuccess: ({ period, ...rest }) => ({ entries: renewedEntries(rest), period }),
    }),
  }));
  const entries = Array.flatMap(
    [
      ...Array.getSuccesses(products),
      ...Array.getSuccesses(domains),
      ...renewedDomains,
      ...goingOn,
      ...Array.getSuccesses(Array.map(named, Struct.get("renewal"))),
    ],
    (each): ReadonlyArray<Entry> => each.entries,
  );
  /** What a bundle takes off, or a promotion if it is none. */
  const offBy = (which: string | null) =>
    Amount.sumAll(Array.flatMap(entries, ({ bundle, off }) => (bundle === which ? [off] : [])));
  const credit =
    seesCredit && buyer.id !== null ? yield* ofAccount(buyer.id)(Invoices.creditAtOnce(totals.total)) : Amount.zero;
  const left = Amount.subtract(totals.total, credit);
  const found = { products: Array.getSuccesses(cart.products), domains: Array.getSuccesses(cart.domains) };
  const only = yield* Ways.ofOrder({ products: found.products, renewedServices });
  const hindrance = Pricing.hindranceOf(buyer, wanted) ?? (Option.isNone(only) && left > 0 ? "ways_apart" : null);
  const exempt = WithdrawalRights.exemptIn(settings, {
    products: Array.flatMap(found.products, (item) => Array.map([item, ...item.addons], Struct.get("product"))),
    domains: Array.map(found.domains, ({ item }) => item.name),
  });
  return {
    currency,
    taxedIn: null,
    taxesFollowAddress: false,
    products: Array.zipWith(wanted.products, products, ({ cycle, domain, productId }, priced) => ({
      productId,
      cycle,
      ...Result.match(priced, {
        onFailure: (refusal) => ({ refusal, lines: [], period: null, isOwnDomain: false, fields: [] }),
        onSuccess: ({ entries: own, fields, item }) => ({
          refusal: null,
          lines: linesOf(own),
          period: item.period ?? null,
          isOwnDomain:
            domain !== null &&
            !isGiven(item.product, domain) &&
            !Array.some(wanted.domains, ({ name }) => name === domain),
          fields,
        }),
      }),
    })),
    domains: Array.zipWith(wanted.domains, domains, ({ kind, name }, priced) => ({
      name,
      kind,
      ...Result.match(priced, {
        onFailure: (refusal) => ({ refusal, lines: [], premium: false, includedYears: null, fields: [] }),
        onSuccess: ({ domain: { includedYears, premium }, entries: own, fields }) => ({
          refusal: null,
          lines: linesOf(own),
          premium: Predicate.isNotNull(premium),
          includedYears,
          fields: Array.map(fields, RegistryFields.readBy(buyer.wording)),
        }),
      }),
    })),
    renewals: Array.map(renewedDomains, ({ domain, entries: own }) => ({ domainId: domain.id, lines: linesOf(own) })),
    renewedServices: Array.map(goingOn, ({ entries: own, service }) => ({
      serviceId: service.id,
      lines: linesOf(own),
    })),
    renewedNames: Array.zipWith(wanted.renewedNames, named, ({ name }, { offered: years, renewal }) => ({
      name,
      years,
      ...Result.match(renewal, {
        onFailure: (refusal) => ({ refusal, lines: [], period: null }),
        onSuccess: ({ entries: own, period }) => ({ refusal: null, lines: linesOf(own), period }),
      }),
    })),
    promotion:
      wanted.promotion === null
        ? null
        : {
            code: Predicate.isString(wanted.promotion) ? wanted.promotion : wanted.promotion.code,
            off: offBy(null),
            lowers: Array.dedupe(
              Array.flatMap(entries, ({ bundle, lines, off }) =>
                off > 0 && bundle === null ? Array.map(Array.take(lines, 1), Struct.get("name")) : [],
              ),
            ),
            rate: promotion?.discount._tag === "Percent" ? promotion.discount.rate : null,
            refusal: Result.match(cart.promotion, { onFailure: reasonOf, onSuccess: () => null }),
          },
    bundles: Array.map(cart.bundles, ({ parts, ...bundle }) => ({
      ...Struct.pick(bundle, ["bundleId", "name", "set", "slug"]),
      off: offBy(BundlePrices.keyOf(bundle)),
      refusal: Result.match(parts, { onFailure: reasonOf, onSuccess: () => null }),
    })),
    adjustments: Array.map(cart.adjustments, ({ amount, reason }) => ({
      reason: buyer.wording.translate(reason),
      amount,
    })),
    subtotal: totals.subtotal,
    taxes,
    taxInclusive,
    taxId,
    ...Struct.pick(totals, ["isEstimate", "total"]),
    credit,
    later: laterOf(entries, buyer.taxes),
    year: yearOf(entries, cart, buyer, today),
    refusal: hindrance === null ? null : { rule: hindrance },
    // What the credit pays needs no way to pay, and products that have none in common get none.
    ways:
      Option.isNone(only) || (credit > 0 && credit === totals.total)
        ? []
        : yield* Payments.seenAtOrder(
            { ...buyer, language: buyer.wording.language, country: buyer.region },
            { amount: left, currency },
            only.value,
          ),
    withdrawal: WithdrawalRights.noticeOf(
      rule,
      yield* Orders.wantedIn({
        ...found,
        renewed: renewals.length + renewedNames.length + renewedServices.length,
        total: totals.total,
      }),
      {
        domains: Array.map(found.domains, Struct.get("item")),
        exempt: Array.dedupe([
          ...Array.map(exempt.products, ({ name }) => buyer.wording.translate(name)),
          ...Array.map(exempt.domains, buyer.wording.format.host),
        ]),
        keepsSetup: WithdrawalRights.keepsSetup(
          Array.map(
            Array.flatMap(found.products, (item) => [item, ...item.addons]),
            WithdrawalRights.sold,
          ),
        ),
        today,
      },
    ),
  } satisfies CartQuote;
});
