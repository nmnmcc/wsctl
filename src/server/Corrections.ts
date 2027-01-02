/**
 * Credit notes and debit notes. They are the only way to change what there is
 * to pay for an invoice that was issued, and each is a document of its own.
 * What the invoice holds then may be more or less than that, which is for the
 * ledger to settle.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { Array, Effect, pipe, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { CalendarDate } from "#domain/CalendarDate";
import * as Corrections from "#domain/Corrections";
import { Refused } from "#domain/Errors";
import type { CorrectionId } from "#domain/Ids";
import * as Tax from "#domain/Tax";
import type { CorrectionKind, Standing } from "#domain/Vocabulary";

import { actingAdmin } from "./Actor.ts";
import * as Assessing from "./Assessing.ts";
import * as Clearances from "./Clearances.ts";
import { Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Electronic from "./Electronic.ts";
import { payerOf } from "./Issuing.ts";
import type { Invoice } from "./Ledger.ts";
import * as Numbers from "./Numbers.ts";
import { Account, accountMoney, auditAccount, first, known, Office } from "./Operation.ts";
import * as Submissions from "./Submissions.ts";
import * as TaxClasses from "./TaxClasses.ts";
import * as TaxRecords from "./TaxRecords.ts";

type Item = Invoice["items"][number];

/** What a note does to what there is to pay: a credit note takes from it, and a debit note adds to it. */
export const changeOf = (kind: CorrectionKind, total: Amount.Amount): Amount.Amount =>
  kind === "credit_note" ? Amount.negate(total) : total;

/** The taxes as they were when the invoice was raised. */
export const policyOf = (
  invoice: Pick<Invoice, "reverseCharge" | "taxCompound" | "taxes" | "taxInclusive" | "taxPerLine">,
): Tax.Policy => ({
  ...invoice.taxes,
  compound: invoice.taxCompound,
  inclusive: invoice.taxInclusive,
  perLine: invoice.taxPerLine,
  reverseCharge: invoice.reverseCharge,
});

/** The lines that are still billed. */
export const billedOf = ({ items }: Pick<Invoice, "items">): ReadonlyArray<Item> =>
  Array.filter(items, ({ standing }) => standing === "billed");

interface Note {
  readonly kind: CorrectionKind;
  readonly totals: Tax.Totals;
  /** The service that was asked for a debit note. A credit note gives back what others have said before. */
  readonly assessed: Tax.Assessor | null;
  readonly reason: string;
  readonly lines: ReadonlyArray<Electronic.Line>;
  /** What a debit note alone says. */
  readonly dueOn: CalendarDate | null;
}

/** Issues a correction, described as its invoice is. */
const write = Effect.fnUntraced(function* (invoice: Invoice, { assessed, dueOn, kind, lines, reason, totals }: Note) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { customer } = yield* Account;
  const number = yield* Numbers.take(kind);
  const policy = policyOf(invoice);
  const payer = yield* payerOf(customer);
  // Its description names it before it is there.
  const { id } = yield* known(
    first(
      writer
        .select({ id: sql<CorrectionId>`uuidv7()` })
        .from(tables.invoices)
        .where(eq(tables.invoices.id, invoice.id)),
    ),
  );
  const document: Electronic.Document = {
    id,
    kind,
    number,
    issuedOn: today,
    dueOn,
    note: reason,
    preceding: { number: invoice.number ?? "", issuedOn: invoice.issuedOn },
    lines,
    totals,
    paid: Amount.zero,
  };
  const electronic = yield* Electronic.ofCorrection(invoice, policy, payer, document);
  yield* writer.insert(tables.corrections).values({
    ...totals,
    id,
    assessed,
    invoiceId: invoice.id,
    adminId: yield* actingAdmin,
    kind,
    number,
    issuedOn: today,
    reason,
    electronic,
  });
  const isHeld = yield* Clearances.order(invoice, policy, payer, document, id);
  yield* Electronic.orderDelivery(electronic, invoice.id, id, isHeld);
  yield* auditAccount({
    _tag: kind === "credit_note" ? "CreditNoteIssued" : "DebitNoteIssued",
    invoiceId: invoice.id,
    invoice: invoice.number ?? "",
    note: number,
    total: yield* accountMoney(totals.total),
  });
  return id;
});

interface Taken {
  readonly item: Item;
  readonly amount: Amount.Amount;
}

/** What becomes of lines that are taken back whole. */
type Fate = Exclude<Standing, "billed">;

const takeBack = Effect.fnUntraced(function* (
  invoice: Invoice,
  taken: ReadonlyArray<Taken>,
  totals: Tax.Totals,
  reason: string,
  fate: Fate,
) {
  const writer = yield* Writer;
  const { invoiceItems: items, invoices } = tables;
  const lines = Array.map(taken, ({ amount, item }) => ({ ...item, amount, period: Electronic.periodOf(item) }));
  const id = yield* write(invoice, { kind: "credit_note", totals, assessed: null, reason, lines, dueOn: null });
  yield* writer
    .insert(tables.creditedItems)
    .values(Array.map(taken, ({ amount, item }) => ({ correctionId: id, itemId: item.id, amount })));
  yield* writer
    .update(items)
    .set({ standing: fate })
    .where(
      and(
        inArray(
          items.id,
          Array.map(taken, ({ item }) => item.id),
        ),
        eq(items.credited, items.amount),
      ),
    );
  yield* Submissions.order(invoice.id, id);
  yield* TaxRecords.corrected(invoice.id);
  if (totals.total === invoice.payable) {
    yield* writer
      .update(invoices)
      .set({ status: invoice.status === "paid" ? "refunded" : "cancelled", hold: null })
      .where(eq(invoices.id, invoice.id));
  }
  return id;
});

const leftOf = (invoice: Invoice) => Corrections.corrected(invoice, invoice.corrections);

/** Takes back all that is left of an invoice, which ends it. */
export const creditAll = Effect.fn("Corrections.creditAll")((invoice: Invoice, reason: string, fate: Fate) =>
  takeBack(
    invoice,
    Array.map(billedOf(invoice), (item) => ({ item, amount: Corrections.restOf(item) })),
    leftOf(invoice),
    reason,
    fate,
  ),
);

/** What a credit note over some lines of an invoice comes to, whole or in part. */
export const worthOf = (invoice: Invoice, taken: ReadonlyArray<Taken>): Tax.Totals => {
  const left = leftOf(invoice);
  const takenOf = (item: Item) =>
    Amount.sumAll(
      Array.map(
        Array.filter(taken, (each) => each.item.id === item.id),
        Struct.get("amount"),
      ),
    );
  return Corrections.creditOf(
    policyOf(invoice),
    left,
    Array.map(taken, ({ amount, item }) => Tax.partOf(item, amount)),
    Array.map(billedOf(invoice), (item) => Tax.partOf(item, Amount.subtract(Corrections.restOf(item), takenOf(item)))),
  );
};

/** Takes back some lines of an invoice, whole or in part. */
export const credit = Effect.fn("Corrections.credit")(function* (
  invoice: Invoice,
  taken: ReadonlyArray<Taken>,
  reason: string,
  fate: Fate,
) {
  const left = leftOf(invoice);
  const totals = worthOf(invoice, taken);
  const isAll = pipe(
    billedOf(invoice),
    // What was free has nothing that could be taken back.
    Array.filter((item) => Corrections.restOf(item) !== 0),
    Array.every((item) =>
      Array.some(taken, (each) => each.item.id === item.id && each.amount === Corrections.restOf(item)),
    ),
  );
  if (isAll || totals.total === left.total) return yield* creditAll(invoice, reason, fate);
  if (totals.total < 0 || totals.total > left.total) {
    return yield* new Refused({ rule: "correction_exceeds_invoice" });
  }
  return yield* takeBack(invoice, taken, totals, reason, fate);
});

/** Takes back an amount with its taxes, which is spread over all that is left of the invoice. */
export const creditAmount = Effect.fn("Corrections.creditAmount")(function* (
  invoice: Invoice,
  amount: Amount.Amount,
  reason: string,
) {
  const left = leftOf(invoice);
  if (amount === left.total) return yield* creditAll(invoice, reason, "withdrawn");
  const billed = billedOf(invoice);
  const { lines, totals } = Corrections.creditFor(
    amount,
    left,
    invoice.taxInclusive,
    Array.map(billed, Corrections.restOf),
  );
  return yield* takeBack(
    invoice,
    pipe(
      Array.zipWith(billed, lines, (item, part) => ({ item, amount: part })),
      Array.filter((taken) => taken.amount !== 0),
    ),
    totals,
    reason,
    "withdrawn",
  );
});

/** Adds lines to an invoice, with the taxes of the invoice. */
export const debit = Effect.fn("Corrections.debit")(function* (
  invoice: Invoice,
  lines: ReadonlyArray<Tax.Line & { readonly description: string; readonly kind: "late_fee" | "manual" }>,
  reason: string,
  dueOn: CalendarDate,
) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const taxes = policyOf(invoice);
  const { assessed, lines: settled } = yield* Assessing.settle(
    { ...Struct.pick(customer, ["id", "currency"]), taxes },
    lines,
  );
  const codeOf = yield* TaxClasses.codes;
  const coded = Array.map(settled, (line) => ({ ...line, code: codeOf(line.taxClassId) }));
  const id = yield* write(invoice, {
    kind: "debit_note",
    totals: Tax.compute(taxes, settled),
    assessed,
    reason,
    lines: Array.map(coded, (line) => ({ ...line, fields: [], period: null })),
    dueOn,
  });
  yield* writer
    .insert(tables.invoiceItems)
    .values(Array.map(coded, (line) => ({ ...line, invoiceId: invoice.id, correctionId: id })));
  yield* Submissions.order(invoice.id, id);
  return id;
});
