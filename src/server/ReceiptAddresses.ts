/**
 * Where somebody wants the receipt of a payment that they make, beside those of the account who always get it. That
 * changes nothing about the account or its contacts, and holds for one attempt to pay.
 */
import { eq, inArray } from "drizzle-orm";
import { Array, Effect, Predicate, Struct } from "effect";

import type { InvoiceId, PayableId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Email } from "#domain/Text";

import { Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { mail } from "./Jobs.ts";
import { Account } from "./Operation.ts";
import * as Payables from "./Payables.ts";

const { receiptAddresses } = tables;

export interface ReceiptAddress {
  readonly email: Email;
  readonly language: Language;
}

/** Everything of the account with which some invoices are paid, without what others pay with a link. */
const payablesOf = Effect.fnUntraced(function* (ids: ReadonlyArray<InvoiceId>) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const joint = yield* writer.query.jointPayments.findMany({
    columns: { id: true },
    where: { customerId: customer.id, invoices: { id: { in: [...ids] } } },
    with: { link: { columns: { jointPaymentId: true } } },
  });
  const own = Array.filter(joint, ({ link }) => Predicate.isNull(link));
  return Array.appendAll<PayableId, PayableId>(ids, Array.map(own, Struct.get("id")));
});

/** Notes where the receipt goes of what somebody begins to pay, and forgets what was said about an earlier attempt. */
export const note = Effect.fn("ReceiptAddresses.note")(function* (id: PayableId, to: ReceiptAddress | null) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const invoices = yield* Payables.invoicesOf(id, customer.id);
  const before = Array.append(yield* payablesOf(Array.map(invoices, Struct.get("id"))), id);
  yield* writer.delete(receiptAddresses).where(inArray(receiptAddresses.payableId, before));
  if (to !== null) yield* writer.insert(receiptAddresses).values({ ...to, payableId: id, customerId: customer.id });
});

/** Sends the receipt to where whoever has paid an invoice wants it, once all is paid that they have paid with it. */
export const settled = Effect.fn("ReceiptAddresses.settled")(function* (invoiceId: InvoiceId) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const joint = yield* writer.query.jointPayments.findMany({
    columns: { id: true },
    where: { customerId: customer.id, invoices: { id: invoiceId } },
  });
  const found = yield* writer.query.receiptAddresses.findMany({
    where: { payableId: { in: [invoiceId, ...Array.map(joint, Struct.get("id"))] } },
  });
  yield* Effect.forEach(
    found,
    Effect.fnUntraced(function* ({ email, language, payableId }) {
      const invoices = yield* Effect.orDie(Payables.invoicesOf(payableId, customer.id));
      if (Array.some(invoices, ({ status }) => status === "unpaid")) return;
      yield* mail(
        { _tag: "Payer", customerId: customer.id, language, to: email },
        { _tag: "PaymentReceipt", payableId },
      );
      yield* writer.delete(receiptAddresses).where(eq(receiptAddresses.payableId, payableId));
    }),
    { discard: true },
  );
});
