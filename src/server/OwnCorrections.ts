/**
 * What changed after the invoices of an account were issued, as its customer sees it: credit notes and debit notes, and
 * money that went back without one, such as what was paid too much.
 */
import { and, type AnyColumn, count, eq, isNull, lt, sql } from "drizzle-orm";
import { Array, Effect, Number, Order, pipe, Struct } from "effect";

import type { CustomerSession } from "#domain/Access";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import {
  corrected,
  type Destination,
  type DestinationKind,
  OwnCorrectionColumn,
  type OwnCorrectionEntry,
  type OwnCorrectionFilter,
  type OwnCorrectionKind,
  type OwnCorrectionSelection,
  type OwnCorrectionSummary,
  type OwnCorrectionView,
} from "#domain/Corrections";
import type { NoteCreditChange } from "#domain/Credit";
import { syntaxesOf } from "#domain/Electronic";
import type { CorrectionId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import type { Cell } from "#domain/Reports";
import * as Tax from "#domain/Tax";
import type { CorrectionKind } from "#domain/Vocabulary";
import { correctionKindName, destinationName } from "#localization/Cells";
import { shown } from "#localization/Sums";

import * as Corrections from "./Corrections.ts";
import * as CreditRefunds from "./CreditRefunds.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { containing, given } from "./database/Search.ts";
import * as Modules from "./Modules.ts";
import { Account, accountMoney, asked, Office } from "./Operation.ts";
import * as OwnFiles from "./OwnFiles.ts";
import { ofPurchase, purchasesIn } from "./Purchases.ts";
import { invoiceName, ofInvoice } from "./Reference.ts";
import { wordingFor } from "./Wording.ts";

/** What says of a note where that went what it took back. */
const ofDestination = {
  returned: { columns: {}, with: { transaction: { columns: { gateway: true, method: true } } } },
  granted: { columns: { id: true } },
} as const;

interface Note {
  readonly kind: CorrectionKind;
  readonly returned: ReadonlyArray<{ readonly transaction: { readonly gateway: string; readonly method: string } }>;
  readonly granted: ReadonlyArray<unknown>;
}

const destinationOf = ({ granted, kind, returned }: Note): Destination | null => {
  if (kind === "debit_note") return null;
  const [back] = returned;
  if (back !== undefined) return { _tag: "Refund", ...back.transaction };
  return Array.isReadonlyArrayNonEmpty(granted) ? { _tag: "Credit" } : { _tag: "Invoice" };
};

/** What is true of the notes whose money went there. */
const goneTo = {
  Refund: { kind: "credit_note" as const, returned: true },
  Credit: { kind: "credit_note" as const, granted: true, NOT: { returned: true } },
  Invoice: { kind: "credit_note" as const, NOT: { OR: [{ returned: true }, { granted: true }] } },
} satisfies Readonly<Record<DestinationKind, unknown>>;

const yearOf = (day: AnyColumn) => sql<string>`to_char(${day}, 'YYYY')`;

/** What comes after an entry of the list, whichever of the two it is, and is of a year. */
const within = (id: AnyColumn, day: AnyColumn, { before, year }: OwnCorrectionFilter) =>
  and(
    before === undefined ? undefined : sql`${id} < ${before}`,
    year === undefined ? undefined : sql`${yearOf(day)} = ${year}`,
  );

/** What is left of a refund once the notes that went out with it have told their parts. */
const isUntold = ({ amount, id }: { readonly amount: AnyColumn; readonly id: AnyColumn }) => {
  const { allocations, corrections } = tables;
  return sql`${amount} + coalesce((
    select sum(${corrections.total}) from ${allocations}
    join ${corrections} on ${corrections.id} = ${allocations.correctionId}
    where ${allocations.transactionId} = ${id}
  ), 0) < 0`;
};

const newest = Order.mapInput(Order.flip(Order.String), ({ id }: OwnCorrectionEntry): string => id);

/** What is meant, the latest first. IDs grow with time, those of notes and those of money alike. */
const find = Effect.fnUntraced(function* (filter: OwnCorrectionFilter, limit?: number) {
  const { destination, kind, search = "" } = filter;
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const like = { ilike: containing(search) };
  const some = limit === undefined ? {} : { limit };
  const notes =
    kind === "refund"
      ? []
      : yield* read.query.corrections.findMany({
          columns: { id: true, kind: true, number: true, issuedOn: true, reason: true, total: true },
          where: {
            kind: given(kind),
            invoice: { customerId: customer.id },
            RAW: ({ id, issuedOn }) => given(within(id, issuedOn, filter)),
            ...(search === "" ? {} : { OR: [{ number: like }, { invoice: { number: like } }] }),
            ...(destination === undefined ? {} : { AND: [goneTo[destination]] }),
          },
          with: { ...ofDestination, invoice: ofInvoice },
          orderBy: { id: "desc" },
          ...some,
        });
  const refunds =
    (kind !== undefined && kind !== "refund") || (destination !== undefined && destination !== "Refund")
      ? []
      : yield* read.query.transactions.findMany({
          columns: { id: true, gateway: true, method: true, reference: true, paidOn: true, amount: true, reason: true },
          where: {
            customerId: customer.id,
            strikeOf: { isNull: true },
            RAW: (table) => given(and(isUntold(table), within(table.id, table.paidOn, filter))),
            ...(search === "" ? {} : { OR: [{ reference: like }, { allocations: { invoice: { number: like } } }] }),
          },
          with: {
            allocations: { columns: {}, with: { invoice: ofInvoice, correction: { columns: { total: true } } } },
          },
          orderBy: { id: "desc" },
          ...some,
        });
  const all: ReadonlyArray<OwnCorrectionEntry> = [
    ...(yield* Effect.forEach(
      notes,
      Effect.fnUntraced(function* (note) {
        return {
          ...Struct.pick(note, ["id", "kind", "number", "issuedOn", "reason", "invoice"]),
          amount: yield* accountMoney(Corrections.changeOf(note.kind, note.total)),
          destination: destinationOf(note),
        } satisfies OwnCorrectionEntry;
      }),
    )),
    ...(yield* Effect.forEach(
      refunds,
      Effect.fnUntraced(function* ({ allocations, amount, gateway, id, method, paidOn, reason, reference }) {
        return {
          id,
          kind: "refund",
          number: reference,
          issuedOn: paidOn,
          invoice: allocations[0]?.invoice ?? null,
          reason,
          amount: yield* accountMoney(
            Amount.sum(
              amount,
              Amount.sumAll(Array.map(allocations, ({ correction }) => correction?.total ?? Amount.zero)),
            ),
          ),
          destination: { _tag: "Refund", gateway, method },
        } satisfies OwnCorrectionEntry;
      }),
    )),
  ];
  return Array.sort(all, newest);
});

/** The notes and refunds of the account, the latest first. */
export const list = Effect.fn("OwnCorrections.list")(function* (filter: OwnCorrectionFilter) {
  return pageOf(Array.take(yield* find(filter, oneMore(filter)), oneMore(filter)), filter);
});

/** What the notes and refunds of this year come to. */
export const summary = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const { corrections, invoices, transactions } = tables;
  const issuedIn = yearOf(corrections.issuedOn);
  const paidIn = yearOf(transactions.paidOn);
  const notes = yield* read
    .select({
      kind: corrections.kind,
      year: issuedIn,
      total: sql`sum(${corrections.total})`.mapWith(corrections.total),
      documents: count(),
    })
    .from(corrections)
    .innerJoin(invoices, eq(invoices.id, corrections.invoiceId))
    .where(eq(invoices.customerId, customer.id))
    .groupBy(corrections.kind, issuedIn);
  const refunds = yield* read
    .select({
      year: paidIn,
      total: sql`-sum(${transactions.amount})`.mapWith(transactions.amount),
      // Those that a note tells of are no documents of their own.
      documents: sql<number>`count(*) filter (where ${isUntold(transactions)})::int`,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.customerId, customer.id),
        lt(transactions.amount, Amount.zero),
        isNull(transactions.strikeOf),
      ),
    )
    .groupBy(paidIn);
  const now = CalendarDate.yearOf(today);
  const ofNow = Array.filter(
    [...notes, ...Array.map(refunds, (refund) => ({ kind: "refund", ...refund }) as const)],
    ({ year }) => year === now,
  );
  const of = (kind: OwnCorrectionKind) =>
    pipe(
      ofNow,
      Array.filter((sum) => sum.kind === kind),
      Array.map(Struct.get("total")),
      Amount.sumAll,
      accountMoney,
    );
  return {
    credited: yield* of("credit_note"),
    added: yield* of("debit_note"),
    refunded: yield* of("refund"),
    documents: Number.sumAll(Array.map(ofNow, Struct.get("documents"))),
    years: pipe(
      [...notes, ...refunds],
      Array.map(Struct.get("year")),
      Array.dedupe,
      Array.sortBy(Order.flip(Order.String)),
    ),
  } satisfies OwnCorrectionSummary;
}).pipe(Effect.withSpan("OwnCorrections.summary"));

const text = (value: string): Cell => ({ _tag: "Text", value });

/** The list as a file for a spreadsheet, all of it at once. */
export const file = Effect.fn("OwnCorrections.file")(function* (
  session: CustomerSession,
  selection: OwnCorrectionSelection,
) {
  const entries = yield* find(selection);
  const modules = yield* Modules.namedOpenly;
  return yield* OwnFiles.table(session, "corrections", OwnCorrectionColumn.literals, (words) =>
    Array.map(entries, ({ amount, destination, invoice, issuedOn, kind, number, reason }) => {
      return {
        issuedOn: { _tag: "Day", value: issuedOn },
        kind: text(correctionKindName(words, kind)),
        number: text(number),
        invoice: text(invoice?.number ?? ""),
        reason: text(reason),
        destination: text(
          destination === null ? "" : destinationName(words, { modules, translate: words.translate }, destination),
        ),
        amount: { _tag: "Money", value: amount },
      } satisfies Readonly<Record<OwnCorrectionColumn, Cell>>;
    }),
  );
});

/** What became of the credit that a note has given. */
const usesOf = Effect.fnUntraced(function* (id: CorrectionId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const uses = yield* CreditRefunds.usesOf(id);
  const found = yield* read.query.creditEntries.findMany({
    columns: { id: true, createdAt: true, reason: true },
    where: { id: { in: Array.map(uses, ({ change }) => change.id) } },
    with: { invoice: { columns: { id: true, number: true }, with: { items: { ...ofPurchase, where: {} } } } },
    orderBy: { id: "asc" },
  });
  return Array.zipWith(uses, found, ({ amount, left }, { invoice, ...entry }): NoteCreditChange => ({
    ...entry,
    amount,
    left,
    invoice:
      invoice === null
        ? null
        : { id: invoice.id, number: invoice.number ?? "", about: purchasesIn(customer.id, invoice.items) },
  }));
});

/** What of the credit of a note can go back to what its invoice was paid with, and to what. */
const backFor = Effect.fnUntraced(function* (note: Parameters<typeof CreditRefunds.waysFor>[0]) {
  const { read } = yield* Database;
  const ways = yield* CreditRefunds.waysFor(note);
  if (Array.isReadonlyArrayEmpty(ways)) return null;
  const payments = yield* read.query.transactions.findMany({
    columns: { gateway: true, method: true },
    where: { id: { in: Array.map(ways, Struct.get("payment")) } },
    orderBy: { id: "asc" },
  });
  return { amount: yield* accountMoney(Amount.sumAll(Array.map(ways, Struct.get("amount")))), ways: payments };
});

/** A credit note or debit note of the account: what is on it, and what it changed about its invoice. */
export const view = Effect.fn("OwnCorrections.view")(function* (id: CorrectionId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const { added, clearances, credited, electronic, invoice, ...note } = yield* asked(
    read.query.corrections.findFirst({
      where: { id, invoice: { customerId: customer.id } },
      with: {
        ...ofDestination,
        granted: { columns: { id: true, amount: true }, with: { refund: { columns: { outcome: true } } } },
        added: { orderBy: { id: "asc" } },
        credited: { with: { item: true }, orderBy: { itemId: "asc" } },
        clearances: { columns: { id: true }, where: { isHeld: true } },
        invoice: { with: { corrections: { orderBy: { id: "asc" } } } },
      },
    }),
  );
  const wording = yield* wordingFor(
    { language: invoice.language, region: invoice.buyer.country, timeZone: null },
    settings,
  );
  const lines = [
    ...Array.map(added, Struct.pick(["amount", "code", "description", "fields", "taxable", "taxClassId"])),
    ...Array.map(credited, ({ amount, item }) => ({
      amount,
      ...Struct.pick(item, ["code", "description", "fields", "taxable", "taxClassId"]),
    })),
  ];
  const earlier = Array.takeWhile(invoice.corrections, (other) => other.id !== id);
  const was = corrected(invoice, earlier);
  const now = corrected(was, [note]);
  const change = (part: "subtotal" | "total") => ({ was: was[part], now: now[part] });
  const held = Array.filter(note.granted, ({ refund }) => refund !== null && refund.outcome === null);
  return {
    ...Struct.pick(note, ["id", "kind", "number", "issuedOn", "reason"]),
    invoice: invoiceName(invoice),
    amount: yield* accountMoney(Corrections.changeOf(note.kind, note.total)),
    destination: destinationOf(note),
    lines: Array.map(shown(invoice, lines, wording), ({ amount, description }) => ({
      description,
      amount: Corrections.changeOf(note.kind, amount),
    })),
    subtotal: change("subtotal"),
    taxes: Array.map(Tax.changes(was.charges, now.charges), ({ name, ...tax }) => ({
      ...tax,
      name: wording.translate(name),
    })),
    total: change("total"),
    ...Struct.pick(invoice, ["seller", "buyer"]),
    einvoice: electronic?.format ?? null,
    syntaxes: syntaxesOf(electronic),
    isHeld: Array.isReadonlyArrayNonEmpty(clearances),
    uses: note.kind === "credit_note" ? yield* usesOf(note.id) : [],
    back: note.kind === "credit_note" ? yield* backFor(note) : null,
    underWay: Array.isReadonlyArrayEmpty(held)
      ? null
      : yield* accountMoney(Amount.negate(Amount.sumAll(Array.map(held, Struct.get("amount"))))),
  } satisfies OwnCorrectionView;
});
