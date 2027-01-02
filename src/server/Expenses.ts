/**
 * What the operator itself pays. An expense is booked on the day that the money went, and stays as it is once an accountant
 * has it: what was wrong is then put right by another one, with an amount below zero.
 */
import { and, eq, ne, sql } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import type { Amount } from "#domain/Amount";
import {
  type ExpenseEntry,
  type ExpenseFilter,
  type ExpenseInput,
  ExpenseOrder,
  type ExpenseView,
} from "#domain/Expenses";
import { BookedId, type ExpenseFileId, type ExpenseId, type SupplierInvoiceId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import { oneMore } from "#domain/Page";
import type { CurrencyCode } from "#domain/Text";

import { actingAdmin } from "./Actor.ts";
import { sending, type StoredFile } from "./Attachments.ts";
import * as Currencies from "./Currencies.ts";
import { Database, Writer } from "./database/Database.ts";
import { ordered } from "./database/Ordered.ts";
import * as tables from "./database/schema/index.ts";
import { matching, searchable } from "./database/Search.ts";
import { dayNumber } from "./InvoiceList.ts";
import { notAhead, refuse } from "./Ledger.ts";
import { asked, audit, first, known } from "./Operation.ts";
import { wayInWords } from "./Transactions.ts";

const { booksHanded, expenseFiles, expenses, supplierFiles } = tables;

const ofFile = { columns: { id: true, name: true, size: true, scan: true }, orderBy: { id: "asc" } } as const;

/** Whether an accountant has an expense in the books of its month. */
const isHanded = Effect.fnUntraced(function* (id: ExpenseId) {
  const { read } = yield* Database;
  return (yield* read.$count(booksHanded, eq(booksHanded.entryId, BookedId.make(id)))) > 0;
});

/** An expense that can still change, locked for that. */
const openOne = Effect.fnUntraced(function* (id: ExpenseId) {
  const writer = yield* Writer;
  const found = yield* asked(first(writer.select().from(expenses).where(eq(expenses.id, id)).for("update")));
  return (yield* isHanded(id)) ? yield* refuse("expense_handed_over") : found;
});

/** An invoice of a supplier is paid once. */
const requireFree = Effect.fnUntraced(function* (invoiceId: SupplierInvoiceId | null, itself: ExpenseId | null) {
  if (invoiceId === null) return undefined;
  const { read } = yield* Database;
  yield* asked(read.query.supplierInvoices.findFirst({ where: { id: invoiceId }, columns: { id: true } }));
  const others = yield* read.$count(
    expenses,
    and(eq(expenses.supplierInvoiceId, invoiceId), itself === null ? undefined : ne(expenses.id, itself)),
  );
  return others > 0 ? yield* refuse("supplier_invoice_entered") : undefined;
});

/** What the log says of one. */
const mentioned = (
  id: ExpenseId,
  { description: expense, supplier }: Pick<typeof expenses.$inferSelect, "description" | "supplier">,
) => ({ expenseId: id, expense, supplier });

const moneyOf = Effect.fnUntraced(function* (found: { readonly amount: Amount; readonly currency: CurrencyCode }) {
  return { amount: found.amount, currency: yield* Currencies.onOffer(found.currency) };
});

const attach = Effect.fnUntraced(function* (expenseId: ExpenseId, files: ReadonlyArray<StoredFile>) {
  const writer = yield* Writer;
  if (Array.isReadonlyArrayEmpty(files)) return;
  yield* writer.insert(expenseFiles).values(Array.map(files, (file) => ({ ...file, expenseId })));
});

export const add = Effect.fn("Expenses.add")(function* (
  { gateway, ...input }: ExpenseInput,
  files: ReadonlyArray<StoredFile>,
) {
  const writer = yield* Writer;
  const amount = yield* moneyOf(input);
  yield* notAhead(input.paidOn);
  yield* requireFree(input.supplierInvoiceId, null);
  const { id } = yield* known(
    first(
      writer
        .insert(expenses)
        .values({ ...input, gateway: yield* wayInWords(gateway), adminId: yield* actingAdmin })
        .returning({ id: expenses.id }),
    ),
  );
  yield* attach(id, files);
  yield* audit({ _tag: "ExpenseAdded", ...mentioned(id, input), amount });
  return id;
});

export const edit = Effect.fn("Expenses.edit")(function* (id: ExpenseId, { gateway, ...input }: ExpenseInput) {
  const writer = yield* Writer;
  const found = yield* openOne(id);
  const amount = yield* moneyOf(input);
  yield* notAhead(input.paidOn);
  yield* requireFree(input.supplierInvoiceId, id);
  yield* writer
    .update(expenses)
    .set({ ...input, gateway: yield* wayInWords(gateway, found.gateway) })
    .where(eq(expenses.id, id));
  yield* audit({ _tag: "ExpenseEdited", ...mentioned(id, input), amount });
});

/** Forgets an expense. What lies in the store of its files goes with the daily sweep. */
export const remove = Effect.fn("Expenses.remove")(function* (id: ExpenseId) {
  const writer = yield* Writer;
  const found = yield* openOne(id);
  yield* writer.delete(expenses).where(eq(expenses.id, id));
  yield* audit({ _tag: "ExpenseDeleted", ...mentioned(id, found), amount: yield* moneyOf(found) });
});

/** Keeps more files with an expense. A bill may come after its month was handed over. */
export const addFiles = Effect.fn("Expenses.addFiles")(function* (id: ExpenseId, files: ReadonlyArray<StoredFile>) {
  const { read } = yield* Database;
  const found = yield* asked(read.query.expenses.findFirst({ where: { id } }));
  if (Array.isReadonlyArrayEmpty(files)) return yield* refuse("file_missing");
  yield* attach(id, files);
  return yield* Effect.forEach(
    files,
    ({ name }) => audit({ _tag: "ExpenseFileAdded", expenseId: id, expense: found.description, file: name }),
    { discard: true },
  );
});

export const removeFile = Effect.fn("Expenses.removeFile")(function* (id: ExpenseFileId) {
  const writer = yield* Writer;
  const { expenseId, name } = yield* asked(writer.query.expenseFiles.findFirst({ where: { id } }));
  const found = yield* openOne(expenseId);
  yield* writer.delete(expenseFiles).where(eq(expenseFiles.id, id));
  yield* audit({ _tag: "ExpenseFileRemoved", expenseId, expense: found.description, file: name });
});

export const download = Effect.fn("Expenses.download")(function* (id: ExpenseFileId) {
  const { read } = yield* Database;
  return yield* sending(yield* asked(read.query.expenseFiles.findFirst({ where: { id } })));
});

const entryOf = <A extends Pick<ExpenseEntry, "id"> & { readonly amount: Amount; readonly tax: Amount }>({
  amount,
  money: currency,
  tax,
  ...rest
}: A & { readonly money: Currency }) => ({
  ...rest,
  amount: { amount, currency },
  tax: { amount: tax, currency },
});

/** How many files there are of an expense, with those of the e-invoice that it pays. */
const filesOf = sql<number>`((select count(*) from ${expenseFiles} where ${expenseFiles.expenseId} = ${expenses.id})
  + (select count(*) from ${supplierFiles} where ${supplierFiles.invoiceId} = ${expenses.supplierInvoiceId}))::int`;

export const list = Effect.fn("Expenses.list")(function* (filter: ExpenseFilter) {
  const { read } = yield* Database;
  const { currencies } = tables;
  const inOrder = ordered(ExpenseOrder, filter, expenses.id, {
    paid: dayNumber(expenses.paidOn),
    supplier: expenses.supplier,
    entered: null,
  });
  const found = yield* read
    .select({
      ...Struct.pick(expenses, ["id", "paidOn", "supplier", "description", "reference", "amount", "tax", "account"]),
      money: Struct.pick(currencies, ["code", "decimals"]),
      files: filesOf,
      place: inOrder.place,
    })
    .from(expenses)
    .innerJoin(currencies, eq(currencies.code, expenses.currency))
    .where(and(matching(filter.search, searchable.expense(expenses)), inOrder.where))
    .orderBy(...inOrder.orderBy)
    .limit(oneMore(filter));
  const { entries, next } = inOrder.partOf(found);
  return { entries: Array.map(entries, (entry): ExpenseEntry => entryOf(entry)), next };
});

export const view = Effect.fn("Expenses.view")(function* (id: ExpenseId) {
  const { read } = yield* Database;
  const found = yield* asked(
    read.query.expenses.findFirst({
      where: { id },
      columns: { currency: false, adminId: false, supplierInvoiceId: false },
      with: {
        money: { columns: { code: true, decimals: true } },
        files: ofFile,
        supplierInvoice: { columns: { id: true, number: true }, with: { files: ofFile } },
      },
    }),
  );
  return { ...entryOf(found), isHanded: yield* isHanded(id) } satisfies ExpenseView;
});
