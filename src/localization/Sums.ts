/** The sums below the lines of invoices and quotes, the same in print and on a page. */
import { Array, pipe, Record, String } from "effect";

import * as Amount from "#domain/Amount";
import type { CalendarDate } from "#domain/CalendarDate";
import type { CorrectionView } from "#domain/Corrections";
import type { Printed } from "#domain/CustomFields";
import { india } from "#domain/IndianTax";
import type { InvoiceView, JointPaymentView } from "#domain/Invoices";
import { type Currency, perhaps } from "#domain/Money";
import type { Party } from "#domain/Party";
import type { PaymentView } from "#domain/Payments";
import type { Named } from "#domain/Purchases";
import type { QuoteView } from "#domain/Quotes";
import type { Rate } from "#domain/Rate";
import type { Shares, Taxable } from "#domain/Tax";

import { counted, during, named } from "./Counted.ts";
import type { Messages } from "./Messages.ts";
import { priceWithTerm } from "./Priced.ts";
import { printedLines } from "./Shown.ts";
import type { Words } from "./Words.ts";

type Wording = Pick<Words<Pick<Messages, "document" | "vocabulary">>, "format" | "messages">;

interface Shown extends Taxable {
  readonly description: string;
  /** The code that authorities have for what it sells. Empty if there is none. */
  readonly code: string;
  readonly fields: ReadonlyArray<Printed>;
  readonly amount: Amount.Amount;
}

type Seller = Pick<Party, "country">;

/** What a line says below what it bills: the code of that, by the name that it has where the seller is, and custom fields. */
export const belowLine = (
  { code, fields }: Pick<Shown, "code" | "fields">,
  { country }: Seller,
  wording: Words<Pick<Messages, "document">>,
): ReadonlyArray<string> => {
  const { document } = wording.messages;
  return [
    ...(code === "" ? [] : [document.field(country === india ? "HSN/SAC" : document.code, code)]),
    ...printedLines(wording, fields),
  ];
};

/** What a line says of what is billed: its description, and what is written below it. */
export const linesOf = (
  line: Pick<Shown, "code" | "description" | "fields">,
  seller: Seller,
  wording: Words<Pick<Messages, "document">>,
): string => Array.join([line.description, ...belowLine(line, seller, wording)], "\n");

/** What a line of a quote says below its name: what was written there, and what it costs from the second period on. */
export const detailsOf = (
  { details, product, renewal }: Pick<QuoteView["lines"][number], "details" | "product" | "renewal">,
  { currency }: Pick<QuoteView, "currency">,
  words: Pick<Words<Pick<Messages, "invoice" | "vocabulary">>, "format" | "messages">,
): ReadonlyArray<string> => [
  ...(details === "" ? [] : [details]),
  ...(product === null || renewal === null
    ? []
    : [words.messages.invoice.priceThen(priceWithTerm(words, { amount: renewal, currency }, product.cycle))]),
];

interface Grouping {
  /** Whether lines that are alike are told as one. */
  readonly groupsLines: boolean;
  readonly seller: Seller;
}

/** The lines of an invoice, each with how many of its kind there are, which is one if all are told by themselves. */
const grouped = <L extends Shown>(
  { groupsLines, seller }: Grouping,
  lines: ReadonlyArray<L>,
  wording: Words<Pick<Messages, "document">>,
): ReadonlyArray<{ readonly line: L; readonly times: number }> =>
  groupsLines
    ? pipe(
        lines,
        Array.groupBy((line) => `${line.amount} ${line.taxable} ${line.taxClassId} ${linesOf(line, seller, wording)}`),
        Record.values,
        Array.map((alike) => ({ line: alike[0], times: alike.length })),
      )
    : Array.map(lines, (line) => ({ line, times: 1 }));

/** The lines of an invoice as its readers see them. */
export const shown = <L extends Shown>(
  grouping: Grouping,
  lines: ReadonlyArray<L>,
  wording: Words<Pick<Messages, "document">>,
): ReadonlyArray<L> =>
  Array.map(grouped(grouping, lines, wording), ({ line, times }) =>
    times === 1
      ? line
      : {
          ...line,
          description: counted(wording, line.description, times),
          amount: Amount.times(line.amount, times),
        },
  );

interface Billed extends Shown {
  /** What the service was that it bills. */
  readonly about: Named | null;
  /** The rate of all taxes on it, if the lines have different ones. */
  readonly taxRate: Rate | null;
  readonly periodStart: CalendarDate | null;
  readonly periodEnd: CalendarDate | null;
}

/** The lines of an invoice for a table that has columns for the time that each covers, and for how many it bills at which price. */
export const itemized = (
  grouping: Grouping,
  lines: ReadonlyArray<Billed>,
  wording: Words<Pick<Messages, "document" | "invoice">>,
) =>
  Array.map(grouped(grouping, lines, wording), ({ line, times }) => {
    const { about, description, periodEnd, periodStart, taxRate } = line;
    const { format, translate } = wording;
    const period = periodStart === null || periodEnd === null ? undefined : { start: periodStart, end: periodEnd };
    const time = period === undefined ? "" : format.period(period);
    const [title = "", ...details] = Array.fromIterable(String.linesIterator(description));
    // Words that say no more than which service it is, how many and when are taken apart. All others stay as they are.
    const service =
      about !== null && title === during(wording, named(wording, translate(about.product), about), period)
        ? about
        : null;
    const amount = Amount.times(line.amount, times);
    const quantity = times * (service?.quantity ?? 1);
    return {
      what:
        service === null
          ? linesOf(line, grouping.seller, wording)
          : Array.join(
              [
                translate(service.product),
                ...(service.domain === null ? [] : [format.host(service.domain)]),
                ...details,
                ...belowLine(line, grouping.seller, wording),
              ],
              "\n",
            ),
      period: service === null && String.includes(time)(title) ? "" : time,
      quantity,
      taxRate,
      /** There is none if the amount cannot be divided. */
      unitPrice: amount % quantity === 0 ? Amount.Amount.make(amount / quantity) : null,
      amount,
    };
  });

export interface Sum {
  readonly label: string;
  readonly value: string;
  /** Whether it is one of the sums that matter most. */
  readonly isTotal: boolean;
}

export interface Summed extends Shares {
  readonly currency: Currency;
  readonly total: Amount.Amount;
  /** Whether it will rather come to another amount, as nobody knows the exact taxes yet. */
  readonly isEstimate?: boolean;
}

/** The rates of some taxes, as far as they have one. */
export const ratesOf = (taxes: Shares["taxes"], { format }: Pick<Wording, "format">): string =>
  format.list(Array.flatMap(taxes, ({ rate }) => (rate === null ? [] : [format.rate(rate)])));

/** The taxes that are a part of a sum, or that come on top of it. */
export const taxesOf = (
  {
    currency,
    isEstimate = false,
    taxes,
    taxInclusive,
  }: Pick<Summed, "currency" | "isEstimate" | "taxes" | "taxInclusive">,
  { format, messages: { document } }: Wording,
): ReadonlyArray<Sum> => {
  const money = (amount: Amount.Amount) => format.money({ amount, currency });
  return Array.map(taxes, ({ amount, base, name, rate }) => ({
    label:
      rate === null
        ? (taxInclusive ? document.taxOnIncluded : document.taxOn)(name, money(base))
        : (taxInclusive ? document.taxIncluded : document.tax)(name, format.rate(rate), money(base)),
    value: format.money(perhaps(isEstimate, { amount, currency })),
    isTotal: false,
  }));
};

/** From the net amount to the sum to pay. */
export const sumsOf = (summed: Summed, wording: Wording): ReadonlyArray<Sum> => {
  const { currency, isEstimate = false, subtotal, taxes, taxInclusive, total } = summed;
  const { format, messages } = wording;
  const { document } = messages;
  const charged = taxesOf(summed, wording);
  const sum = { value: format.money(perhaps(isEstimate, { amount: total, currency })), isTotal: true };
  if (Array.isReadonlyArrayEmpty(taxes)) return [{ label: document.total, ...sum }];
  return taxInclusive
    ? [{ label: document.gross, ...sum }, ...charged]
    : [
        { label: document.net, value: format.money({ amount: subtotal, currency }), isTotal: false },
        ...charged,
        { label: document.gross, ...sum },
      ];
};

/** What is left to pay of several invoices, with its taxes if they are known. */
export const owedOf = (
  { balance: { amount: total, currency }, shares }: Pick<JointPaymentView, "balance" | "shares">,
  wording: Wording,
): ReadonlyArray<Sum> =>
  shares === null
    ? [
        {
          label: wording.messages.document.balance,
          value: wording.format.money({ amount: total, currency }),
          isTotal: true,
        },
      ]
    : sumsOf({ ...shares, currency, total }, wording);

/** Which part of a quote is due at once, and which one later. */
export const depositOf = (
  { currency, deposit, isEstimate }: Pick<QuoteView, "currency" | "deposit" | "isEstimate">,
  { format, messages: { document } }: Wording,
): ReadonlyArray<Sum> => {
  if (deposit === null) return [];
  const row = (label: string, amount: Amount.Amount) => ({
    label,
    value: format.money(perhaps(isEstimate, { amount, currency })),
    isTotal: false,
  });
  return [
    row(document.deposit(format.rate(deposit.share)), deposit.now),
    row(document.rest(format.count(deposit.restAfter)), deposit.rest),
  ];
};

/**
 * What became of the sum to pay: what corrected it, what was paid and went
 * back, what the credit gave or got, and what is left.
 */
export const settlementOf = (
  {
    corrections,
    credit,
    currency,
    paid,
    payments,
    status,
    total,
  }: Pick<InvoiceView, "credit" | "paid" | "status"> & {
    readonly corrections: ReadonlyArray<Pick<CorrectionView, "kind" | "number" | "total">>;
    readonly currency: Currency;
    readonly total: Amount.Amount;
    readonly payments: ReadonlyArray<Pick<PaymentView, "amount" | "kind">>;
  },
  { format, messages: { document, vocabulary } }: Wording,
): ReadonlyArray<Sum> => {
  const money = (amount: Amount.Amount) => format.money({ amount, currency });
  const row = (label: string, amount: Amount.Amount) =>
    amount === 0 ? [] : [{ label, value: money(amount), isTotal: false }];
  // What was taken out of the books was never paid, so that it is no refund.
  const refunded = pipe(
    payments,
    Array.filter(({ kind }) => kind === "refund"),
    Array.map(({ amount }) => Amount.negate(amount)),
    Amount.sumAll,
  );
  const changes = Array.map(corrections, ({ kind, number, total: amount }) => ({
    label: document.numbered(vocabulary.documentKind[kind], number),
    amount: kind === "credit_note" ? Amount.negate(amount) : amount,
  }));
  const payable = Amount.sum(total, Amount.sumAll(Array.map(changes, ({ amount }) => amount)));
  const left = Amount.subtract(payable, Amount.sum(paid, credit));
  // What a paid invoice does not hold is what it sold as credit.
  const used = status === "paid" ? Amount.sum(credit, left) : credit;
  const rows = [
    ...Array.flatMap(changes, ({ amount, label }) => row(label, amount)),
    ...row(document.paid, Amount.negate(Amount.sum(paid, refunded))),
    ...row(document.refunded, refunded),
    ...row(used < 0 ? document.toCredit : document.fromCredit, Amount.negate(used)),
  ];
  // What is left is said as soon as something was paid or corrected, and until then it is the total.
  return Array.isReadonlyArrayEmpty(rows)
    ? rows
    : [...rows, { label: document.balance, value: money(status === "unpaid" ? left : Amount.zero), isTotal: true }];
};
