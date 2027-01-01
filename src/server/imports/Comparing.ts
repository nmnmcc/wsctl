/**
 * Lets two systems invoice the same days. The records come as another system had them on the first day, then wsctl writes the
 * invoices of each day as its daily work does, and these are laid beside those that the other system has written meanwhile.
 * It is part of a trial, so nothing of it stays and nobody hears of it.
 */
import { Array, Effect, Option, Order, pipe, Record, Result, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { ComparedDays, ComparedInvoice, ImportComparison, InvoiceDifference } from "#domain/ImportComparison";
import type { RowOf } from "#domain/Imports";

import * as Daily from "../Daily.ts";
import type * as Ledger from "../Ledger.ts";
import { Office } from "../Operation.ts";
import { noonOf } from "./Passing.ts";
import type { Owner } from "./People.ts";
import { readIn, type Tables } from "./Reading.ts";
import type { Judged } from "./Writing.ts";

/** An invoice of one of the two, with what it is for. */
interface Side {
  /** The services and domains that its lines name, by their IDs here. */
  readonly subjects: ReadonlyArray<string>;
  readonly invoice: ComparedInvoice;
}

interface Pair {
  readonly there: Side;
  readonly here: Side;
}

/** Runs an effect as if it was another day. */
export const onDay =
  (day: CalendarDate.CalendarDate) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(Office, ({ settings }) =>
      Effect.provideService(effect, Office, { settings, today: day, now: noonOf(day) }),
    );

/** The invoices that wsctl writes on these days for the customers who come. */
const written = Effect.fnUntraced(function* ({ from, until }: ComparedDays, { customers }: Judged) {
  const own = new Set<string>(Array.map(customers.coming, ({ value: { owner } }) => owner.id));
  const days = Array.makeBy(CalendarDate.daysUntil(from, until), (index) => CalendarDate.addDays(from, index + 1));
  const found = yield* Effect.forEach(days, (day) => onDay(day)(Daily.invoiceAll((id) => own.has(id))));
  return Array.flatten(found);
});

const sideHere = ({ dueOn, issuedOn, items, subtotal, total }: Ledger.Invoice): Side => ({
  subjects: Array.flatMap(items, ({ domainId, serviceId }) => [
    ...Array.fromNullishOr(serviceId),
    ...Array.fromNullishOr(domainId),
  ]),
  invoice: {
    number: null,
    issuedOn,
    dueOn,
    total,
    tax: Amount.subtract(total, subtotal),
    lines: Array.map(items, Struct.pick(["amount", "description"])),
  },
});

/** What an invoice of the later files is for here. Nothing if it is only for what nobody had on the first day. */
const subjectsOf = (
  lines: ReadonlyArray<RowOf<"lines">>,
  { domains, services }: Judged,
): Option.Option<ReadonlyArray<string>> => {
  const named = Array.flatMap(lines, ({ domain, service }) => [
    ...(service === undefined ? [] : [Result.map(services.find(service), ({ id }): string => id)]),
    ...(domain === undefined ? [] : [Result.map(domains.find(domain), ({ id }): string => id)]),
  ]);
  const found = Array.getSuccesses(named);
  return named.length > 0 && found.length === 0 ? Option.none() : Option.some(found);
};

/** An invoice of the later files. An amount that cannot be read in the currency of its customer leaves it out. */
const sideThere = (
  { dueOn, issuedOn, number, tax1 = "0", tax2 = "0", total: all }: RowOf<"invoices">,
  lines: ReadonlyArray<RowOf<"lines">>,
  { decimals }: Owner,
  judged: Judged,
): Option.Option<Side> => {
  const amount = (text: string) => Amount.parse(text, decimals);
  return Option.gen(function* () {
    const subjects = yield* subjectsOf(lines, judged);
    const total = yield* amount(all);
    const taxes = yield* Option.all([amount(tax1), amount(tax2)]);
    const told = yield* Option.all(
      Array.map(lines, ({ amount: text, description }) =>
        Option.map(amount(text), (of) => ({ description, amount: of })),
      ),
    );
    return {
      subjects,
      invoice: {
        number: number ?? null,
        issuedOn,
        dueOn: dueOn ?? null,
        total,
        tax: Amount.sumAll(taxes),
        lines: told,
      },
    };
  });
};

const distance = ({ here, there }: Pair): number =>
  Math.abs(CalendarDate.daysUntil(there.invoice.issuedOn, here.invoice.issuedOn));

const isSameMoney = ({ here, there }: Pair): boolean =>
  here.invoice.total === there.invoice.total && here.invoice.tax === there.invoice.tax;
const isSameMatter = ({ here, there }: Pair): boolean =>
  Array.isReadonlyArrayNonEmpty(Array.intersection(here.subjects, there.subjects));
/** Some systems do not say what a line is for. */
const isUntold = ({ there }: Pair): boolean => Array.isReadonlyArrayEmpty(there.subjects);

interface Matched {
  readonly pairs: ReadonlyArray<Pair>;
  readonly there: ReadonlyArray<Side>;
  readonly here: ReadonlyArray<Side>;
}

/** Pairs what is left of both sides, each with the nearest in time of those that are meant. */
const pairing =
  (isPair: (pair: Pair) => boolean) =>
  ({ here: open, pairs, there: asked }: Matched): Matched =>
    Array.reduce(asked, { pairs, there: [], here: open }, (left: Matched, there) => {
      const choices = Array.filter(
        Array.map(left.here, (here) => ({ here, there })),
        isPair,
      );
      if (!Array.isReadonlyArrayNonEmpty(choices)) return { ...left, there: [...left.there, there] };
      const pair = Array.min(choices, Order.mapInput(Order.Number, distance));
      return { ...left, pairs: [...left.pairs, pair], here: Array.filter(left.here, (one) => one !== pair.here) };
    });

/** What is the same is found first, so that what is left tells where the two differ. */
const matched = (there: ReadonlyArray<Side>, here: ReadonlyArray<Side>): Matched =>
  pipe(
    { pairs: [], there, here },
    pairing((pair) => isSameMatter(pair) && isSameMoney(pair)),
    pairing((pair) => isUntold(pair) && isSameMoney(pair)),
    pairing(isSameMatter),
    (left) => (left.there.length === 1 && left.here.length === 1 ? pairing(isUntold)(left) : left),
  );

/** How often each number of days is among some. */
const counted = (days: ReadonlyArray<number>): ImportComparison["shifts"] =>
  pipe(
    Array.groupBy(
      Array.filter(days, (each) => each !== 0),
      (each) => `${each}`,
    ),
    Record.values,
    Array.map((alike) => ({ days: Array.headNonEmpty(alike), count: alike.length })),
    (all) =>
      Array.sort(
        all,
        Order.mapInput(Order.Number, ({ days: each }: ImportComparison["shifts"][number]) => each),
      ),
  );

const totalOf = (sides: ReadonlyArray<Side>) => Amount.sumAll(Array.map(sides, ({ invoice }) => invoice.total));

/** Since when somebody can see a difference. */
const seenOn = ({ here, there }: InvoiceDifference): string => (there ?? here)?.issuedOn ?? "";

/** Compares what the later files have with what wsctl writes in the same days. The records of the first files are there already. */
export const compared = Effect.fn("Comparing.compared")(function* (
  files: Tables,
  later: Tables,
  judged: Judged,
  days: ComparedDays,
) {
  const { coming } = judged.customers;
  const before = new Set(Array.map(files.invoices, ({ cells }) => String.trim(cells["id"] ?? "")));
  const linesOf = Array.groupBy(readIn(later.lines), ({ invoice }) => invoice);
  const owners = new Map(Array.map(coming, ({ id, value: { owner } }) => [id, owner] as const));
  const since = Array.filter(
    readIn(later.invoices),
    ({ id, issuedOn }) => !before.has(id) && !CalendarDate.isAfter(issuedOn, days.until),
  );
  const told = Array.getSomes(
    Array.map(since, (invoice) =>
      pipe(
        Option.fromUndefinedOr(owners.get(invoice.customer)),
        Option.flatMap((owner) => sideThere(invoice, linesOf[invoice.id] ?? [], owner, judged)),
        Option.map((side) => ({ customer: invoice.customer, side })),
      ),
    ),
  );
  const there = Array.groupBy(told, ({ customer }) => customer);
  const here = Array.groupBy(yield* written(days, judged), ({ customerId }) => customerId);
  const accounts = Array.map(coming, ({ id, value: { owner } }) => {
    const sides = {
      there: Array.map(there[id] ?? [], Struct.get("side")),
      here: Array.map(here[owner.id] ?? [], sideHere),
    };
    const { pairs, ...alone } = matched(sides.there, sides.here);
    const [equal, unequal] = Array.partition(pairs, (pair) =>
      isSameMoney(pair) ? Result.succeed(pair) : Result.fail(pair),
    );
    const about = {
      customer: { id, name: owner.company === "" ? owner.name : owner.company },
      currency: { code: owner.currency, decimals: owner.decimals },
    };
    return {
      currency: about.currency,
      sides,
      equal,
      differences: [
        ...Array.map(unequal, (pair) => ({ ...about, there: pair.there.invoice, here: pair.here.invoice })),
        ...Array.map(alone.there, ({ invoice }) => ({ ...about, there: invoice, here: null })),
        ...Array.map(alone.here, ({ invoice }) => ({ ...about, there: null, here: invoice })),
      ],
    };
  });
  const equal = Array.flatMap(accounts, Struct.get("equal"));
  return {
    equal: equal.length,
    shifts: counted(
      Array.map(equal, (pair) => CalendarDate.daysUntil(pair.there.invoice.issuedOn, pair.here.invoice.issuedOn)),
    ),
    others: since.length - told.length,
    sums: Array.map(Record.values(Array.groupBy(accounts, ({ currency }) => currency.code)), (alike) => {
      const { currency } = Array.headNonEmpty(alike);
      return {
        there: { currency, amount: totalOf(Array.flatMap(alike, ({ sides }) => sides.there)) },
        here: { currency, amount: totalOf(Array.flatMap(alike, ({ sides }) => sides.here)) },
      };
    }),
    differences: Array.sort(Array.flatMap(accounts, Struct.get("differences")), Order.mapInput(Order.String, seenOn)),
  } satisfies Partial<ImportComparison>;
});
