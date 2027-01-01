/**
 * Time that was paid for and that a service does not need any more, as it ends or as a cheaper plan costs less. What was
 * paid for it goes back by credit notes over the lines with which it was paid, so that the taxes on it go back too.
 */
import { Array, Effect, pipe, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as Tax from "#domain/Tax";

import * as Corrections from "./Corrections.ts";
import { Database } from "./database/Database.ts";
import * as Invoices from "./Invoices.ts";
import * as Ledger from "./Ledger.ts";
import type * as Services from "./Services.ts";

/** So much of a line that was paid. */
export type Part = Effect.Success<ReturnType<typeof Services.unusedLines>>[number];

export const sumOf = (parts: ReadonlyArray<Part>): Amount.Amount =>
  Amount.sumAll(Array.map(parts, Struct.get("amount")));

/** The same parts, each less by as much, so that they come to an amount together. */
export const lowered = (parts: ReadonlyArray<Part>, to: Amount.Amount): ReadonlyArray<Part> =>
  pipe(
    Array.zipWith(parts, Amount.shares(to, Array.map(parts, Struct.get("amount")), sumOf(parts)), (part, amount) => ({
      ...part,
      amount,
    })),
    Array.filter(({ amount }) => amount !== 0),
  );

/** The invoices on which some lines are, each with what is taken back of it. */
const byInvoice = Effect.fnUntraced(function* (parts: ReadonlyArray<Part>) {
  const { read } = yield* Database;
  const invoices = yield* read.query.invoices.findMany({
    where: { id: { in: Array.map(parts, Struct.get("invoiceId")) } },
    with: Ledger.withLines,
    orderBy: { id: "asc" },
  });
  return Array.map(invoices, (invoice) => ({
    invoice,
    taken: Array.flatMap(Corrections.billedOf(invoice), (item) =>
      pipe(
        Array.filter(parts, ({ id }) => id === item.id),
        Array.map(({ amount }) => ({ item, amount })),
      ),
    ),
  }));
});

/** What the credit notes over some lines come to, with their taxes. */
export const worthOf = Effect.fn("UnusedTime.worthOf")(function* (parts: ReadonlyArray<Part>) {
  const notes = Array.map(yield* byInvoice(parts), ({ invoice, taken }) => Corrections.worthOf(invoice, taken));
  const sum = (part: "subtotal" | "total") => Amount.sumAll(Array.map(notes, Struct.get(part)));
  return {
    subtotal: sum("subtotal"),
    charges: Array.reduce(Array.map(notes, Struct.get("charges")), Array.empty<Tax.Charge>(), Tax.sum),
    total: sum("total"),
  };
});

/** Writes these credit notes, and has what they come to become credit. */
export const giveBack = Effect.fn("UnusedTime.giveBack")(function* (
  parts: ReadonlyArray<Part>,
  { isMailed, reason }: { readonly reason: string; readonly isMailed: boolean },
) {
  yield* Effect.forEach(
    yield* byInvoice(parts),
    Effect.fnUntraced(function* ({ invoice, taken }) {
      const correctionId = yield* Corrections.credit(invoice, taken, reason, "withdrawn");
      yield* Ledger.settle(yield* Ledger.again(invoice), "InvoiceReduced");
      if (isMailed) yield* Invoices.announce("CreditNoteIssued", correctionId);
    }),
    { discard: true },
  );
});
