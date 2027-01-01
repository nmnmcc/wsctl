/**
 * What has to be the same there and here: what was invoiced and paid, what is still to be paid, what customers have in
 * advance, and what goes on costs in a year. What cannot be taken over is counted there all the same, so it shows as a difference.
 */
import { and, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import { Array, Effect, Option, Order, Record, Result, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as Cycle from "#domain/Cycle";
import type { ImportSum } from "#domain/Imports";
import type { Currency } from "#domain/Money";
import { BilledServiceStatus, isBilledService, isLiveDomain, LiveDomainStatus } from "#domain/Vocabulary";

import { Writer } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import { type Ground, oneOf } from "./Ground.ts";
import { invoicesOf } from "./Money.ts";
import { readIn, type Tables } from "./Reading.ts";
import type { Judged } from "./Writing.ts";

/** A part of one of the sums. */
interface Part {
  readonly of: Exclude<ImportSum["of"], "recurring">;
  readonly currency: Currency;
  readonly amount: Amount.Amount;
}

/** What is paid again and again, each time for so many months. */
interface Going {
  readonly currency: Currency;
  readonly months: number;
  readonly amount: Amount.Amount;
}

const parts = ["invoiced", "paid", "open", "credit"] as const;

/** The same amount with the other sign, as it is written. */
const less = (text = "0"): string => (String.startsWith("-")(text) ? String.slice(1)(text) : `-${text}`);

/** What went out, which is written with a minus by some, and without by others. */
const out = (text = "0"): string => (String.startsWith("-")(text) ? text : `-${text}`);

/** What the files say. A line that cannot be read is in no sum, and neither is anything of which nobody knows the currency. */
const there = ({ catalog }: Ground, files: Tables, { customers }: Judged) => {
  const named = new Map(Array.map(files.customers, ({ cells }) => [cells["id"] ?? "", cells["currency"]] as const));
  const currencyOf = (customer: string): Option.Option<Currency> =>
    Result.match(customers.find(customer), {
      onSuccess: ({ currency: code, decimals }) => Option.some({ code, decimals }),
      onFailure: () => {
        if (!named.has(customer)) return Option.none();
        const code = named.get(customer);
        const found = code === undefined ? catalog.ownCurrency : Result.getSuccess(catalog.currency(code));
        return Option.map(found, Struct.pick(["code", "decimals"]));
      },
    });
  const partsOf = (customer: string, amounts: Partial<Record<Part["of"], ReadonlyArray<string | undefined>>>) =>
    Option.match(currencyOf(customer), {
      onNone: () => [],
      onSome: ({ code, decimals }): ReadonlyArray<Part> =>
        Array.flatMap(parts, (of) =>
          Array.flatMap(amounts[of] ?? [], (text = "0") =>
            Array.map(Option.toArray(Amount.parse(text, decimals)), (amount) => ({
              of,
              currency: { code, decimals },
              amount,
            })),
          ),
        ),
    });
  const invoices = readIn(files.invoices);
  const unpaid = new Set(
    Array.filterMap(invoices, ({ id, status }) => (status === "unpaid" ? Result.succeed(id) : Result.failVoid)),
  );
  const invoiceOf = invoicesOf(files);
  const goingOf = (customer: string, months: number, text = "0"): ReadonlyArray<Going> =>
    Option.match(currencyOf(customer), {
      onNone: () => [],
      onSome: (currency) =>
        Array.map(Option.toArray(Amount.parse(text, currency.decimals)), (amount) => ({ currency, months, amount })),
    });
  const going = [
    ...Array.flatMap(readIn(files.services), ({ customer, cycle, recurringAmount, status }) =>
      isBilledService(status) && Cycle.isRecurring(cycle)
        ? goingOf(customer, Cycle.monthsOf(cycle), recurringAmount)
        : [],
    ),
    ...Array.flatMap(readIn(files.domains), ({ customer, recurringAmount, status, years = 1 }) =>
      isLiveDomain(status) ? goingOf(customer, 12 * years, recurringAmount) : [],
    ),
  ];
  const single = [
    ...Array.flatMap(readIn(files.customers), ({ credit, id }) => partsOf(id, { credit: [credit] })),
    ...Array.flatMap(invoices, ({ credit, customer, status, total }) =>
      partsOf(customer, {
        invoiced: status === "cancelled" ? [] : [total],
        open: status === "unpaid" ? [total, less(credit)] : [],
      }),
    ),
    ...Array.flatMap(readIn(files.payments), (payment) => {
      const moved = [payment.amount, out(payment.refund)];
      const isForUnpaid = unpaid.has(invoiceOf(payment) ?? "");
      return partsOf(payment.customer, { paid: moved, open: isForUnpaid ? Array.map(moved, less) : [] });
    }),
  ];
  return { single, going };
};

/** What the records here say that are not refused, once they are written. */
const here = Effect.fnUntraced(function* ({ customers: owners, domains: held, money, services: running }: Judged) {
  const writer = yield* Writer;
  const { currencies, customers, domains, invoices, services, transactions } = tables;
  const currency = { code: currencies.code, decimals: currencies.decimals };
  const total = (amount: SQL) => sql`coalesce(sum(${amount}), 0)`.mapWith(invoices.total);
  const billed = yield* writer
    .select({
      currency,
      invoiced: total(sql`${invoices.total}`),
      open: total(
        sql`case when ${invoices.status} = 'unpaid' then ${invoices.payable} - ${invoices.paid} - ${invoices.credit} end`,
      ),
    })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(and(oneOf(invoices.id, money.invoices.records, "uuid"), ne(invoices.status, "cancelled")))
    .groupBy(currencies.code);
  const paid = yield* writer
    .select({ currency, paid: total(sql`${transactions.amount}`) })
    .from(transactions)
    .innerJoin(customers, eq(customers.id, transactions.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(oneOf(transactions.id, money.payments.records, "uuid"))
    .groupBy(currencies.code);
  const kept = yield* writer
    .select({ currency, credit: total(sql`${customers.credit}`) })
    .from(customers)
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(oneOf(customers.id, owners.records, "uuid"))
    .groupBy(currencies.code);
  const hosted = yield* writer
    .select({ currency, cycle: services.cycle, amount: total(sql`${services.recurringAmount}`) })
    .from(services)
    .innerJoin(customers, eq(customers.id, services.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(and(oneOf(services.id, running.records, "uuid"), inArray(services.status, BilledServiceStatus.literals)))
    .groupBy(currencies.code, services.cycle);
  const registered = yield* writer
    .select({ currency, years: domains.years, amount: total(sql`${domains.recurringAmount}`) })
    .from(domains)
    .innerJoin(customers, eq(customers.id, domains.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(and(oneOf(domains.id, held.records, "uuid"), inArray(domains.status, LiveDomainStatus.literals)))
    .groupBy(currencies.code, domains.years);
  const going = [
    ...Array.flatMap(hosted, ({ amount, currency: each, cycle }): ReadonlyArray<Going> =>
      Cycle.isRecurring(cycle) ? [{ currency: each, months: Cycle.monthsOf(cycle), amount }] : [],
    ),
    ...Array.map(registered, ({ amount, currency: each, years }): Going => ({
      currency: each,
      months: 12 * years,
      amount,
    })),
  ];
  const single = [
    ...Array.flatMap(billed, ({ currency: each, invoiced, open }): ReadonlyArray<Part> => [
      { of: "invoiced", currency: each, amount: invoiced },
      { of: "open", currency: each, amount: open },
    ]),
    ...Array.map(paid, ({ currency: each, paid: amount }): Part => ({ of: "paid", currency: each, amount })),
    ...Array.map(kept, ({ credit: amount, currency: each }): Part => ({ of: "credit", currency: each, amount })),
  ];
  return { single, going };
});

/** What it comes to in a year. Periods of the same length are added up first, so that both sides round alike. */
const inYear = (all: ReadonlyArray<Going>, currency: Currency) => ({
  currency,
  amount: Amount.sumAll(
    Array.map(
      Record.values(
        Array.groupBy(
          Array.filter(all, (one) => one.currency.code === currency.code),
          ({ months }) => `${months}`,
        ),
      ),
      (same) => Amount.scale(Amount.sumAll(Array.map(same, Struct.get("amount"))), 12, Array.headNonEmpty(same).months),
    ),
  ),
});

const sumOf = (all: ReadonlyArray<Part>, of: Part["of"], currency: Currency) => ({
  currency,
  amount: Amount.sumAll(
    Array.map(
      Array.filter(all, (part) => part.of === of && part.currency.code === currency.code),
      Struct.get("amount"),
    ),
  ),
});

/** Each sum in each currency, as the files have it and as it is here now. */
export const sumsOf = Effect.fn("Sums.sumsOf")(function* (ground: Ground, files: Tables, judged: Judged) {
  const asked = there(ground, files, judged);
  const found = yield* here(judged);
  const currencies = Array.dedupe(
    Array.map([...asked.single, ...asked.going, ...found.single, ...found.going], ({ currency }) => currency),
  );
  const inOrder = Array.sort(
    currencies,
    Order.mapInput(Order.String, ({ code }: Currency) => code),
  );
  return Array.flatMap(inOrder, (currency): ReadonlyArray<ImportSum> => [
    ...Array.map(parts, (of) => ({
      of,
      there: sumOf(asked.single, of, currency),
      here: sumOf(found.single, of, currency),
    })),
    { of: "recurring", there: inYear(asked.going, currency), here: inYear(found.going, currency) },
  ]);
});
