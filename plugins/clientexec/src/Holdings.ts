import { Answers } from "@nmnmcc/wsctl/plugin";
/**
 * What a client has. Nothing there says by itself until when something is paid and how often: only the invoices do, whose
 * lines name the period and the package that they are for.
 */
import { Array, BigDecimal, DateTime, Option, Order, Record, String } from "effect";

import type { DayOf } from "./Asking.ts";
import { isOnce, type Price, type Rhythm } from "./Catalogue.ts";

const { decimalIn, isNothing, isYes, partsOf, text, yes } = Answers;

/** What a line of an invoice is for, by the numbers that are built in. */
const lineTypes = { package: "-1", addon: "-4" };

/** What was charged for a package, and for which time. */
interface Charge {
  readonly entry: Answers.Entry;
  readonly rhythm: Rhythm;
  readonly from: string;
  readonly until: string;
  readonly isPaid: boolean;
}

/** The day on which the next period begins. Nobody says whether a period ends with its last day or with that one. */
const untilOf = (from: string, end: string, { months }: Rhythm): string => {
  const next = Option.map(DateTime.make(from), DateTime.add({ months }));
  const last = Option.map(next, DateTime.subtract({ days: 1 }));
  return Option.contains(Option.map(last, DateTime.formatIsoDateUtc), end)
    ? Option.match(next, { onNone: () => end, onSome: DateTime.formatIsoDateUtc })
    : end;
};

/** All charges by the package that they are for. */
export const chargesOf = (
  invoices: ReadonlyArray<Answers.Entry>,
  rhythms: ReadonlyMap<string, Rhythm>,
  dayOf: DayOf,
): Readonly<Record<string, ReadonlyArray<Charge>>> =>
  Record.map(
    Array.groupBy(
      Array.flatMap(invoices, (invoice) => Array.map(partsOf(invoice, "entries"), (entry) => ({ entry, invoice }))),
      ({ entry }) => text(entry, "package_id"),
    ),
    (group) =>
      Array.map(group, ({ entry, invoice }) => {
        const rhythm = rhythms.get(text(entry, "billing_cycle_id")) ?? {
          cycle: text(entry, "billing_cycle_name"),
          months: 0,
        };
        const from = dayOf(entry, "period_start");
        const until = untilOf(from, dayOf(entry, "period_end"), rhythm);
        return { entry, rhythm, from, until, isPaid: text(invoice, "status_id") === "1" };
      }),
  );

const ofType = (charges: ReadonlyArray<Charge>, type: string) =>
  Array.filter(charges, ({ entry }) => text(entry, "billing_type_id") === type);

const byBegin = Order.mapInput(Order.String, ({ from }: Charge) => from);
const latestOf = (charges: ReadonlyArray<Charge>): Option.Option<Charge> =>
  Option.map(Option.liftPredicate(charges, Array.isReadonlyArrayNonEmpty), Array.max(byBegin));

/** Until when something is paid, or since when it is not. */
const paidUntilOf = (charges: ReadonlyArray<Charge>): string => {
  const paid = Array.map(
    Array.filter(charges, ({ isPaid }) => isPaid),
    ({ until }) => until,
  );
  if (Array.isReadonlyArrayNonEmpty(paid)) return Array.max(paid, Order.String);
  const unpaid = Array.map(charges, ({ from }) => from);
  return Array.isReadonlyArrayNonEmpty(unpaid) ? Array.min(unpaid, Order.String) : "";
};

const totalIn = (price: BigDecimal.BigDecimal, { entry }: Charge): string =>
  BigDecimal.format(BigDecimal.multiply(price, decimalIn(entry, "quantity")));

/** What is known of everything that packages are of. */
export interface Ware {
  readonly product: Answers.Entry;
  readonly prices: ReadonlyArray<Price>;
}

export interface Known {
  readonly wares: ReadonlyMap<string, Ware>;
  readonly servers: ReadonlyMap<string, string>;
  readonly states: ReadonlyMap<string, State>;
  readonly charges: Readonly<Record<string, ReadonlyArray<Charge>>>;
  readonly dayOf: DayOf;
  readonly today: string;
}

/** What a status there means, which can have any name. */
export type State = "active" | "cancelled" | "ending" | "expired" | "pending" | "suspended";

const flags: ReadonlyArray<readonly [flag: string, state: State]> = [
  ["is_pending_cancellation", "ending"],
  ["is_active", "active"],
  ["is_suspended", "suspended"],
  ["is_cancelled", "cancelled"],
  ["is_expired", "expired"],
  ["is_pending", "pending"],
];

export const statesOf = (statuses: ReadonlyArray<Answers.Entry>): ReadonlyMap<string, State> =>
  new Map(
    Array.flatMap(statuses, (status) =>
      Option.match(
        Array.findFirst(flags, ([flag]) => isYes(status, flag)),
        { onNone: () => [], onSome: ([, state]) => [[text(status, "id"), state] as const] },
      ),
    ),
  );

/** A package, with the client whose it is. */
export interface Held {
  readonly customer: string;
  readonly currency: string;
  readonly one: Answers.Entry;
  readonly more: Answers.Entry;
}

export const isDomain = ({ one }: Held): boolean => text(one, "product_type") === "3";

/** What something costs the next time: what was agreed, or what its product costs now, or what it was charged last. */
const nextPrice = ({ currency, one }: Held, prices: ReadonlyArray<Price>, { cycle }: Rhythm, name: string) => {
  const agreed = text(one, "custom_price");
  const priced = Array.findFirst(prices, (price) => price.currency === currency && price.rhythm.cycle === cycle);
  return agreed || Option.match(priced, { onNone: () => "", onSome: ({ told }) => text(told, name) });
};

const termsOf = (held: Held, known: Known, name: string, usual: Rhythm) => {
  const charges = ofType(known.charges[text(held.one, "id")] ?? [], lineTypes.package);
  const latest = latestOf(charges);
  const rhythm = Option.match(latest, { onNone: () => usual, onSome: (charge) => charge.rhythm });
  const prices = known.wares.get(text(held.one, "product_id"))?.prices ?? [];
  const price = nextPrice(held, prices, rhythm, name);
  return {
    charges,
    rhythm,
    amount: Option.match(latest, {
      onNone: () => price,
      onSome: (charge) =>
        totalIn(decimalIn(price === "" ? charge.entry : { price }, price === "" ? "unit_price" : "price"), charge),
    }),
    paidUntil: paidUntilOf(charges),
  };
};

/** What was never charged is free, or has the only cycle in which it is sold. Of several, the check asks which one it is. */
const usualOf = ({ one }: Held, { wares }: Known): Rhythm => {
  const prices = wares.get(text(one, "product_id"))?.prices ?? [];
  const agreed = text(one, "custom_price");
  if (agreed === "" ? Array.every(prices, ({ told }) => isNothing(text(told, "price"))) : isNothing(agreed)) {
    return { cycle: "free", months: 0 };
  }
  const [only, ...others] = prices;
  return only !== undefined && Array.isReadonlyArrayEmpty(others) ? only.rhythm : { cycle: "", months: 0 };
};

/** What a package is shown as begins with its number and its product, and ends with its domain if it has one. */
const domainIn = ({ one }: Held): string =>
  /([a-z\d-]+(?:\.[a-z\d-]+)+)\)?$/i.exec(
    String.replace(`#${text(one, "id")} - ${text(one, "product_name")}`, "")(text(one, "reference")),
  )?.[1] ?? "";

const stateOf = ({ one }: Held, { states }: Known): State | undefined => states.get(text(one, "status"));

const serviceStatuses: Readonly<Record<State, string>> = {
  active: "active",
  cancelled: "terminated",
  ending: "active",
  expired: "terminated",
  pending: "pending",
  suspended: "suspended",
};

/** The add-ons that are still charged. One that stands on no newer invoice than its package is over. */
const addonsOf = (held: Held, parent: string, status: string, known: Known) => {
  const all = known.charges[parent] ?? [];
  const last = Option.match(latestOf(ofType(all, lineTypes.package)), {
    onNone: () => "",
    onSome: ({ until }) => until,
  });
  const since = last < known.today ? last : known.today;
  const groups = Record.values(Array.groupBy(ofType(all, lineTypes.addon), ({ entry }) => text(entry, "description")));
  return Array.flatMap(groups, (charges) => {
    const [first, latest] = [Array.min(charges, byBegin), Array.max(charges, byBegin)];
    return isOnce(latest.rhythm) || latest.until < since
      ? []
      : [
          {
            // The first line for it stays what it is, whatever is charged later.
            id: `addon-${text(first.entry, "id")}`,
            customer: held.customer,
            parent,
            name: text(latest.entry, "description") || "-",
            taxed: isYes(latest.entry, "taxable") ? "yes" : "no",
            status,
            cycle: latest.rhythm.cycle,
            recurringAmount: totalIn(decimalIn(latest.entry, "unit_price"), latest),
            registeredOn: first.from,
            paidUntil: paidUntilOf(charges),
          },
        ];
  });
};

/** A package that is no domain, with its add-ons. */
export const servicesOf = (held: Held, known: Known, affiliates: ReadonlyMap<string, string>) => {
  const { more, one } = held;
  const id = text(one, "id");
  const state = stateOf(held, known);
  const status = state === undefined ? text(one, "status") : serviceStatuses[state];
  const { amount, paidUntil, rhythm } = termsOf(held, known, "price", usualOf(held, known));
  return [
    {
      id,
      customer: held.customer,
      product: known.wares.has(text(one, "product_id")) ? text(one, "product_id") : "",
      name: known.wares.has(text(one, "product_id")) ? "" : text(one, "product_name"),
      status,
      domain: String.toLowerCase(text(more, "domain") || domainIn(held)),
      username: text(more, "username"),
      server: known.servers.get(text(more, "server_id")) ?? "",
      ip: text(more, "ip_address"),
      cycle: rhythm.cycle,
      ...(isOnce(rhythm) ? { firstAmount: amount } : { recurringAmount: amount }),
      registeredOn: text(one, "date_activated"),
      paidUntil,
      // It is not told when it ends, only that it does.
      endsOn: state === "ending" ? paidUntil : "",
      affiliate: affiliates.get(id) ?? "",
    },
    ...(status === "active" || status === "suspended" ? addonsOf(held, id, status, known) : []),
  ];
};

const domainStatuses: Readonly<Record<State, string>> = {
  active: "active",
  cancelled: "cancelled",
  ending: "active",
  expired: "expired",
  pending: "pending",
  suspended: "expired",
};

export const domainOf = (held: Held, known: Known, rhythms: ReadonlyMap<string, Rhythm>) => {
  const { more, one } = held;
  const state = stateOf(held, known);
  const usual = rhythms.get(text(more, "period")) ?? { cycle: "", months: 0 };
  const { amount, paidUntil, rhythm } = termsOf(held, known, "renew", usual);
  return {
    id: text(one, "id"),
    customer: held.customer,
    name: String.toLowerCase(text(more, "domain")),
    registrar: text(more, "registrar"),
    status: state === undefined ? text(one, "status") : domainStatuses[state],
    years: rhythm.months > 0 && rhythm.months % 12 === 0 ? `${rhythm.months / 12}` : "",
    recurringAmount: amount,
    registeredOn: text(one, "date_activated"),
    paidUntil,
    autoRenew: isYes(more, "auto_renew") && state !== "ending" ? "yes" : "no",
  };
};

const isDraft = (invoice: Answers.Entry): boolean => text(invoice, "status_id") === "-1";
export const isIssued = (invoice: Answers.Entry): boolean => !isDraft(invoice);

/** One that is called credited stays so, as nobody says what that means, and the check asks. */
const invoiceStatuses: Readonly<Record<string, string>> = {
  0: "unpaid",
  1: "paid",
  2: "cancelled",
  3: "refunded",
  4: "unpaid",
  5: "unpaid",
};

const isTaxed = (entry: Answers.Entry): boolean => isYes(entry, "taxable") && !isNothing(text(entry, "unit_tax"));
const netOf = (entry: Answers.Entry): BigDecimal.BigDecimal =>
  BigDecimal.multiply(decimalIn(entry, "unit_price"), decimalIn(entry, "quantity"));

export const invoiceOf = (invoice: Answers.Entry, own: string, dayOf: DayOf) => {
  const status = text(invoice, "status_id");
  const taxed = BigDecimal.sumAll(Array.map(Array.filter(partsOf(invoice, "entries"), isTaxed), netOf));
  return {
    id: text(invoice, "id"),
    customer: text(invoice, "client_id"),
    number: text(invoice, "id"),
    status: invoiceStatuses[status] ?? String.toLowerCase(text(invoice, "status_name")),
    issuedOn: dayOf(invoice, "date_created"),
    dueOn: dayOf(invoice, "due_date"),
    paidOn: dayOf(invoice, "date_paid"),
    total: Answers.inCurrency(text(invoice, "total"), text(invoice, "currency"), own),
    // Only the sum of the taxes is told.
    ...(isNothing(text(invoice, "tax"))
      ? {}
      : { tax1: text(invoice, "tax"), tax1Rate: Answers.rateOf(decimalIn(invoice, "tax"), taxed) }),
  };
};

/** What a line of an invoice can be for. */
export interface Holding {
  readonly services: ReadonlySet<string>;
  readonly domains: ReadonlySet<string>;
}

export const linesOf = (invoice: Answers.Entry, { domains, services }: Holding) =>
  Array.map(partsOf(invoice, "entries"), (entry) => {
    const one = text(entry, "package_id");
    return {
      invoice: text(invoice, "id"),
      description: text(entry, "description") || "-",
      amount: BigDecimal.format(netOf(entry)),
      taxed: yes(isTaxed(entry)) || "no",
      service: services.has(one) ? one : "",
      domain: domains.has(one) ? one : "",
    };
  });

const named = (word: string): string => (word === "none" || word === "NA" ? "" : word);

/**
 * What was paid for an invoice. Nobody says which transactions bring money and which take it back, so they come only if they
 * are what the invoice was paid with. Otherwise it is one payment, as the invoice says it.
 */
export const paymentsOf = (
  invoice: Answers.Entry,
  transactions: ReadonlyArray<Answers.Entry>,
  own: string,
  dayOf: DayOf,
) => {
  const status = text(invoice, "status_id");
  const paid = decimalIn(invoice, "amount_paid");
  if (!BigDecimal.isPositive(paid) || !Array.contains(["1", "4", "5"], status)) return [];
  const shared = { customer: text(invoice, "client_id"), invoice: text(invoice, "id") };
  const moved = Array.filter(transactions, (one) => isYes(one, "accepted") && !isNothing(text(one, "amount")));
  const sum = BigDecimal.sumAll(Array.map(moved, (one) => decimalIn(one, "amount")));
  const amountIn = (amount: string) => Answers.inCurrency(amount, text(invoice, "currency"), own);
  return BigDecimal.equals(sum, paid)
    ? Array.map(moved, (one) => ({
        ...shared,
        id: text(one, "id"),
        gateway: named(text(one, "plugin_used")),
        reference: named(text(one, "transaction_id")),
        paidOn: text(one, "transaction_date"),
        amount: amountIn(text(one, "amount")),
      }))
    : [
        {
          ...shared,
          id: `invoice-${text(invoice, "id")}`,
          // Before it is paid as a whole, it names how the rest will be.
          gateway: status === "1" ? text(invoice, "payment_method") : "",
          reference: text(invoice, "payment_reference"),
          paidOn: dayOf(invoice, "date_paid") || dayOf(invoice, "date_created"),
          amount: amountIn(text(invoice, "amount_paid")),
        },
      ];
};
