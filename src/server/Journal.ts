/**
 * The books of the operator in double entry, written from the same entries as
 * the statements of account, so that the journal says what the ledger says.
 * An invoice or a debit note moves what it charges from revenue and tax to what
 * customers owe, and a credit note moves it back. Money moves from where it
 * arrives to the invoices that got it, to the credit of the customer, or to
 * what was only noted. Credit moves between what customers owe and what they
 * have paid in advance. Commission is an expense on the day on which an
 * affiliate gets it, be it as credit or as money.
 */
import { sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Schema, Stream } from "effect";

import * as Amount from "#domain/Amount";
import { type BooksFilter, type BooksPart, journalColumns, Omission } from "#domain/Books";
import { CalendarDate } from "#domain/CalendarDate";
import { CreditReason } from "#domain/Credit";
import { Refused } from "#domain/Errors";
import { memberStates } from "#domain/EuropeanUnion";
import { BookedId, InvoiceId } from "#domain/Ids";
import { Taken } from "#domain/Payments";
import * as Rate from "#domain/Rate";
import type { Cell } from "#domain/Reports";
import { AccountNumber, type BookAccounts, companyCountry, DebtorNumber } from "#domain/Settings";
import { type Span, spanOf } from "#domain/Spans";
import * as TaxId from "#domain/TaxId";
import { CountryCode, CurrencyCode } from "#domain/Text";

import { Charging, dayIn, documents, grants, isOwnCredit, movements, salesOf } from "./Books.ts";
import { encode } from "./Csv.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { asked, Office } from "./Operation.ts";
import { type Reads, type Wording, wordingFor } from "./Wording.ts";

const { affiliates, booksHanded, creditEntries, currencies, customers, expenses, invoices, payouts, selfBillings } =
  tables;

const Invoice = { invoiceId: InvoiceId, invoice: Schema.String };

/** An invoice or a note, with what it adds of each part, which is negative for a credit note. */
const Document = {
  ...Invoice,
  ...Charging,
  reverseCharge: Schema.Boolean,
  /** The buyer, as the invoice names them. */
  country: Schema.optionalKey(CountryCode),
  taxId: Schema.String,
};
type Document = Schema.Struct.Type<typeof Document>;

/** Money that moved, and how much of it invoices got and the credit of the customer. */
const Money = {
  invoices: Schema.Array(Schema.Struct(Invoice)),
  reference: Schema.String,
  gateway: Schema.String,
  amount: Amount.Amount,
  fee: Amount.Amount,
  allocated: Amount.Amount,
  credited: Amount.Amount,
  /** What the processor took in another currency, which the books do not count. */
  taken: Schema.optionalKey(Taken),
};
type Money = Schema.Struct.Type<typeof Money>;

/** What was booked, with what its postings need to know. */
const What = Schema.TaggedUnion({
  Invoiced: Document,
  Debited: { ...Document, note: Schema.String },
  Credited: { ...Document, note: Schema.String },
  Paid: Money,
  PaidBack: Money,
  Struck: Money,
  /** Credit given or taken for no invoice. */
  Granted: { reason: CreditReason, amount: Amount.Amount },
  /** Credit that went from the customer to an invoice, or back if the amount is positive. */
  Moved: { invoice: Schema.String, reason: CreditReason, amount: Amount.Amount },
  /** What an affiliate got, with the tax in it. */
  Commissioned: {
    /** The number of the invoice about it, or what stands on the transfer if there is none. */
    reference: Schema.String,
    total: Amount.Amount,
    tax: Amount.Amount,
    reverseCharge: Schema.Boolean,
    becameCredit: Schema.Boolean,
  },
  /** What the operator has paid, with the tax in it. */
  Spent: {
    supplier: Schema.String,
    description: Schema.String,
    reference: Schema.String,
    gateway: Schema.String,
    total: Amount.Amount,
    tax: Amount.Amount,
    account: Schema.optionalKey(AccountNumber),
  },
});

export const Booked = Schema.Struct({
  id: BookedId,
  day: CalendarDate,
  /** The number of the customer. What the operator has paid belongs to none. */
  customer: Schema.NullOr(Schema.Int),
  what: What,
  currency: Schema.Struct({ code: CurrencyCode, decimals: Schema.Int }),
  /** Why DATEV cannot be told of it, or nothing. */
  omission: Schema.NullOr(Omission.fields.reason),
});
export type Booked = typeof Booked.Type;

const decodeBooked = Schema.decodeUnknownEffect(Schema.Struct({ entry: Booked }));

/** An entry of `bookings` as `Booked` has it. */
export const bookedAs = sql`jsonb_build_object('id', bookings.id, 'day', bookings.day::text,
  'customer', bookings.customer_number, 'what', bookings.what, 'currency', bookings.currency,
  'omission', bookings.omission)`;

/** The days that are asked about, and which entries of them. */
export interface Asked extends Span {
  readonly part?: BooksPart | undefined;
}

const isAsked = (part: BooksPart | undefined) =>
  part === undefined
    ? sql`true`
    : part === "open"
      ? sql`${booksHanded.handoverId} is null`
      : sql`${booksHanded.handoverId} = ${part}`;

/** Everything that was booked on the days of a span, with the handover that it went with if there was one. */
export const bookings = Effect.fnUntraced(function* ({ from, part, until }: Asked) {
  const { settings } = yield* Office;
  const zone = DateTime.zoneToString(settings.timeZone);
  return sql`${documents(null)}, ${movements(null)}, bookings as (
      select booked.day, booked.id, booked.customer_id, ${customers.number} as customer_number, booked.what,
        ${booksHanded.handoverId} as handover_id,
        jsonb_build_object('code', ${currencies.code}, 'decimals', ${currencies.decimals}) as currency,
        case when ${currencies.code} <> 'EUR' then 'currency'
          when jsonb_path_exists(booked.what, '$.charges[*] ? (@.level == 2 && @.amount != 0)') then 'two_taxes'
          end as omission
      from (
        select documents.day, documents.id, documents.customer_id, null as currency, jsonb_strip_nulls(jsonb_build_object(
          '_tag', documents.kind, 'invoiceId', documents.invoice_id, 'invoice', documents.invoice,
          'note', documents.note, 'total', documents.total, 'charges', documents.charges,
          'funds', documents.funds, 'untaxed', documents.untaxed, 'reverseCharge', ${invoices.reverseCharge},
          'country', ${invoices.buyer} ->> 'country', 'taxId', ${invoices.buyer} ->> 'taxId'
        )) as what
        from documents join ${invoices} on ${invoices.id} = documents.invoice_id
        -- What only sells credit charges nothing.
        where documents.total <> documents.funds or documents.untaxed <> 0
        union all
        select day, id, customer_id, null, jsonb_strip_nulls(jsonb_build_object(
          '_tag', kind, 'invoices', invoices, 'reference', reference, 'gateway', gateway, 'amount', amount,
          'fee', fee, 'allocated', allocated, 'credited', credited, 'taken', taken
        ))
        from movements
        union all
        select ${dayIn(creditEntries.createdAt, zone)}, ${creditEntries.id}, ${creditEntries.customerId}, null,
          case when ${creditEntries.invoiceId} is null
            then jsonb_build_object('_tag', 'Granted', 'reason', ${creditEntries.reason}, 'amount', ${creditEntries.amount})
            else jsonb_build_object('_tag', 'Moved', 'invoice', coalesce(${invoices.number}, ''),
              'reason', ${creditEntries.reason}, 'amount', ${creditEntries.amount}) end
        from ${creditEntries}
        left join ${invoices} on ${invoices.id} = ${creditEntries.invoiceId}
        -- What became credit of money is booked with the money, and what became credit of commission with that.
        where (${creditEntries.invoiceId} is not null or ${grants(null)})
          and ${isOwnCredit} and ${creditEntries.reason} ->> '_tag' <> 'Commission'
        union all
        select ${payouts.paidOn}, ${payouts.id}, ${affiliates.customerId}, null, jsonb_build_object(
          '_tag', 'Commissioned', 'reference', coalesce(${selfBillings.number}, ${payouts.reference}, ''),
          'total', ${payouts.amount} + bill.tax, 'tax', bill.tax,
          'reverseCharge', coalesce(${selfBillings.reverseCharge}, false), 'becameCredit', ${payouts.reference} is null
        )
        from ${payouts}
        join ${affiliates} on ${affiliates.id} = ${payouts.affiliateId}
        left join ${selfBillings} on ${selfBillings.payoutId} = ${payouts.id}
        cross join lateral (select taxes_of(coalesce(${selfBillings.charges}, '[]')) as tax) as bill
        union all
        select ${expenses.paidOn}, ${expenses.id}, null, ${expenses.currency}, jsonb_strip_nulls(jsonb_build_object(
          '_tag', 'Spent', 'supplier', ${expenses.supplier}, 'description', ${expenses.description},
          'reference', ${expenses.reference}, 'gateway', ${expenses.gateway}, 'total', ${expenses.amount},
          'tax', ${expenses.tax}, 'account', ${expenses.account}
        ))
        from ${expenses}
      ) as booked
      left join ${customers} on ${customers.id} = booked.customer_id
      join ${currencies} on ${currencies.code} = coalesce(booked.currency, ${customers.currency})
      left join ${booksHanded} on ${booksHanded.entryId} = booked.id
      where booked.day between ${from}::date and ${until}::date and ${isAsked(part)}
    )`;
});

/** What was booked on the days of a span, in the order in which it was written. */
export const bookedIn = Effect.fnUntraced(function* (span: Asked) {
  const { stream } = yield* Database;
  const rows = yield* Stream.runCollect(
    stream(sql`with ${yield* bookings(span)}
      select ${bookedAs} as entry from bookings order by day, id`),
  );
  return yield* Effect.forEach(rows, (row) => Effect.map(Effect.orDie(decodeBooked(row)), ({ entry }) => entry));
});

/** What programs ask of revenue that is taxed in another country of the European Union. */
interface Abroad {
  /** The code of the country, or the number of the buyer, who owes the tax. */
  readonly place: string;
  /** What was charged there. Nothing if the buyer owes it. */
  readonly rate: Rate.Rate | null;
}

/** One amount that leaves one account and arrives at another. */
export interface Posting {
  readonly day: CalendarDate;
  /** The number of the document that it is about: an invoice, a note, or a payment. */
  readonly document: string;
  readonly text: string;
  readonly debit: string;
  readonly credit: string;
  readonly amount: Amount.Amount;
  readonly currency: Booked["currency"];
  readonly abroad: Abroad | null;
  /** What is booked, if that is a document of wsctl: an invoice or a note. */
  readonly issued: BookedId | null;
}

/** A posting whose amount is never negative: what would be, goes the other way. */
const posting = (
  of: Omit<Posting, "amount" | "credit" | "debit">,
  debit: string,
  credit: string,
  amount: Amount.Amount,
): Posting =>
  amount < 0
    ? { ...of, debit: credit, credit: debit, amount: Amount.negate(amount) }
    : { ...of, debit, credit, amount };

type Words = Wording;

/** An account, and what it says of revenue there. */
interface Revenue {
  readonly account: string;
  readonly abroad: Abroad | null;
}

/** The same of what a document taxes alike, with the account of that tax. */
interface Taxed extends Revenue {
  readonly tax: string;
}

/**
 * The account of what a customer owes: one of their own if customers have such, and otherwise that of all. It also is that
 * of all for whoever comes after the last number that is of customers.
 */
export const owedOn = ({ debtors, receivable }: BookAccounts, customer: number | null): string => {
  const own = debtors === undefined || customer === null ? "" : `${globalThis.Number(debtors) + customer}`;
  return Schema.is(DebtorNumber)(own) && own.length === debtors?.length ? own : receivable;
};

/** The account for revenue that is taxed at a rate and sold to a country. One for that country comes before one for any. */
export const revenueAt = ({ revenue }: BookAccounts, rate: Rate.Rate, country: CountryCode | null) => {
  const ofRate = Array.filter(revenue, (each) => each.rate === rate);
  return Option.orElse(
    Array.findFirst(ofRate, (each) => each.country !== undefined && each.country === country),
    () => Array.findFirst(ofRate, (each) => each.country === undefined),
  );
};

const revenueAccount = Effect.fnUntraced(function* (
  accounts: BookAccounts,
  document: Document,
  at: Rate.Rate | null,
  format: Words["format"],
) {
  const { settings } = yield* Office;
  const isAbroad = (country: CountryCode) =>
    Array.contains(memberStates, country) && country !== companyCountry(settings);
  if (document.reverseCharge) {
    const buyer = Option.filter(TaxId.read(document.taxId, document.country ?? null), ({ country }) =>
      isAbroad(country),
    );
    const abroad = Option.map(buyer, ({ text }): Abroad => ({ place: text, rate: null }));
    return { account: accounts.reverseCharge, abroad: Option.getOrNull(abroad), tax: accounts.tax } satisfies Taxed;
  }
  // What a service has taxed has no rate by which it could find an account of its own.
  if (at === Rate.zero || at === null) {
    return { account: accounts.untaxed, abroad: null, tax: accounts.tax } satisfies Taxed;
  }
  const found = revenueAt(accounts, at, document.country ?? null);
  const {
    account,
    country,
    rate,
    tax = accounts.tax,
  } = yield* Effect.fromOption(found).pipe(
    Effect.mapError(
      () =>
        new Refused({
          rule: "books_rate_without_account",
          detail: Array.join([format.rate(at), document.invoice], ", "),
        }),
    ),
  );
  const abroad = country !== undefined && isAbroad(country) ? { place: TaxId.prefixOf(country), rate } : null;
  return { account, abroad, tax } satisfies Taxed;
});

/**
 * Where what a document charges goes: its revenue, its tax and what it does
 * not tax. What it sells of credit is paid in advance and charges nothing.
 * Programs that take the tax out of revenue by themselves get the revenue with
 * its tax.
 */
const partsOf = Effect.fnUntraced(function* (
  accounts: BookAccounts,
  document: Document,
  isGross: boolean,
  format: Words["format"],
) {
  const { second, sold, untaxed } = salesOf(document);
  const parts = yield* Effect.forEach(
    sold,
    Effect.fnUntraced(function* ({ net, rate, tax }) {
      const { tax: account, ...revenue } = yield* revenueAccount(accounts, document, rate, format);
      // A program takes the tax out by the rate of the account.
      return isGross && rate !== null
        ? [[revenue, Amount.sum(net, tax)] as const]
        : [[revenue, net] as const, [{ account, abroad: null }, tax] as const];
    }),
  );
  return [
    ...Array.flatten(parts),
    [{ account: accounts.tax, abroad: null }, second],
    [{ account: accounts.untaxed, abroad: null }, untaxed],
  ] satisfies ReadonlyArray<readonly [Revenue, Amount.Amount]>;
});

const moneyAccount = (accounts: BookAccounts, gateway: string) => accounts.money[gateway] ?? accounts.elsewhere;

/** The postings of what was booked. Those of nothing are left out. */
export const postingsOf = (accounts: BookAccounts, isGross: boolean, { format, messages }: Words) => {
  const change = messages.statement.change(format);
  return ({ currency, customer, day, id, what }: Booked): Effect.Effect<ReadonlyArray<Posting>, Refused, Office> => {
    const owed = owedOn(accounts, customer);
    const about = (document: string, text: string) => ({
      day,
      document,
      text,
      currency,
      abroad: null,
      issued: null,
    });
    const charged = (document: Document, number: string, text: string) =>
      Effect.map(partsOf(accounts, document, isGross, format), (parts) =>
        Array.map(parts, ([{ abroad, account }, part]) =>
          posting({ ...about(number, text), abroad, issued: id }, owed, account, part),
        ),
      );
    const moved = (money: Money, text: string) => {
      const { allocated, amount, credited, fee, reference } = money;
      const at = moneyAccount(accounts, money.gateway);
      const noted = Amount.subtract(amount, Amount.sum(allocated, credited));
      return Effect.succeed([
        posting(about(reference, text), at, owed, allocated),
        posting(about(reference, text), at, accounts.credit, credited),
        posting(about(reference, text), at, accounts.noted, noted),
        posting(about(reference, messages.statement.fee(reference)), accounts.fees, at, fee),
      ]);
    };
    const all = What.match(what, {
      Invoiced: (invoiced) => charged(invoiced, invoiced.invoice, change.Invoiced(invoiced)),
      Debited: (debited) => charged(debited, debited.note, change.Debited(debited)),
      Credited: (credited) => charged(credited, credited.note, change.Credited(credited)),
      Paid: (paid) => moved(paid, change.Paid(paid)),
      PaidBack: (paidBack) => moved(paidBack, change.PaidBack(paidBack)),
      Struck: (struck) => moved(struck, change.Struck(struck)),
      Granted: (granted) =>
        Effect.succeed([
          posting(
            about("", change.Granted({ ...granted, _tag: "Granted" })),
            accounts.grants,
            accounts.credit,
            granted.amount,
          ),
        ]),
      Moved: ({ amount, invoice, reason }) =>
        Effect.succeed([
          posting(about(invoice, change.Granted({ _tag: "Granted", reason })), owed, accounts.credit, amount),
        ]),
      Commissioned: ({ becameCredit, reference, reverseCharge, tax, total }) => {
        const to = becameCredit ? accounts.credit : accounts.elsewhere;
        const expense = reverseCharge ? accounts.commissionAbroad : accounts.commission;
        const text = about(reference, change.Granted({ _tag: "Granted", reason: { _tag: "Commission" } }));
        return Effect.succeed([
          posting(text, expense, to, Amount.subtract(total, tax)),
          posting(text, accounts.inputTax, to, tax),
        ]);
      },
      Spent: ({ account = accounts.expenses, description, gateway, reference, supplier, tax, total }) => {
        const from = moneyAccount(accounts, gateway);
        const text = about(reference, messages.statement.spent(supplier, description));
        return Effect.succeed([
          posting(text, account, from, Amount.subtract(total, tax)),
          posting(text, accounts.inputTax, from, tax),
        ]);
      },
    });
    return Effect.map(
      all,
      Array.filter(({ amount }) => amount !== 0),
    );
  };
};

/** The accounts of the operator, without which there are no books. */
export const accountsOf = Effect.flatMap(Office, ({ settings }) =>
  Effect.fromNullishOr(settings.bookAccounts).pipe(Effect.mapError(() => new Refused({ rule: "books_not_set_up" }))),
);

/** The accounts that hold for what is asked about. What was handed over keeps those that it had. */
export const accountsFor = Effect.fnUntraced(function* ({ part }: Asked) {
  if (part === undefined || part === "open") return yield* accountsOf;
  const { read } = yield* Database;
  const { accounts } = yield* asked(read.query.booksHandovers.findFirst({ where: { id: part } }));
  return accounts;
});

/** The postings of some days: all, or those that DATEV takes, whose accounts take the tax out by themselves. */
export const postingsIn = Effect.fnUntraced(function* (span: Asked, isForDatev: boolean, words: Words) {
  const accounts = yield* accountsFor(span);
  const booked = yield* bookedIn(span);
  const told = isForDatev ? Array.filter(booked, ({ omission }) => omission === null) : booked;
  return Array.flatten(yield* Effect.forEach(told, postingsOf(accounts, isForDatev, words)));
});

/** The journal of some days as a table, one posting in each row, in the language of whoever asks. */
export const journal = Effect.fn("Journal.journal")(function* (
  { part, ...filter }: BooksFilter,
  { language, timeZone }: Omit<Reads, "region">,
) {
  const { settings, today } = yield* Office;
  const span = spanOf(filter, today);
  const wording = yield* wordingFor({ language, timeZone, region: companyCountry(settings) }, settings);
  const postings = yield* postingsIn({ ...span, part }, false, wording);
  const rows = Array.map(postings, ({ amount, credit, currency, day, debit, document, text }): ReadonlyArray<Cell> => [
    { _tag: "Day", value: day },
    { _tag: "Text", value: document },
    { _tag: "Text", value: text },
    { _tag: "Text", value: debit },
    { _tag: "Text", value: credit },
    { _tag: "Money", value: { amount, currency } },
    { _tag: "Text", value: currency.code },
  ]);
  return {
    name: `journal-${span.from}-${span.until}.csv`,
    type: "text/csv; charset=utf-8",
    content: encode(
      Array.map(journalColumns, (column) => wording.messages.report.column[column]),
      Stream.fromIterable(rows),
      wording,
      yield* Modules.named,
    ),
  };
});
