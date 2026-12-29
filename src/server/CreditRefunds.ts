/**
 * Credit of credit notes that goes back to what their invoices were paid with, as customers want. It is held from the
 * moment on which they say so, and is there again if the payment provider refuses.
 */
import { eq } from "drizzle-orm";
import { Array, Effect, Order, Schema, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { CorrectionId, CreditEntryId } from "#domain/Ids";
import type { Job } from "#domain/Job";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refundCredit } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { ModuleError } from "./modules/ModuleError.ts";
import { Account, accountMoney, asked, auditAccount, inquiry, Office, operation, withAccount } from "./Operation.ts";
import * as Payments from "./Payments.ts";

type Entry = typeof tables.creditEntries.$inferSelect;
type Change = Pick<Entry, "amount" | "correctionId" | "id">;

/** What is left of credit that came at one time. */
interface Lot extends Pick<Change, "correctionId" | "id"> {
  readonly left: Amount.Amount;
}

const byAge = Order.mapInput(Order.String, ({ id }: Lot) => id);

/**
 * What of each change of the credit of an account is about that of a note, the earliest first. All credit is alike, so
 * what came first is used first. Only what is taken for a note is taken from what that has given, as far as it is there.
 */
export const partsOf = <A extends Change>(
  note: CorrectionId,
  changes: ReadonlyArray<A>,
): ReadonlyArray<{ readonly change: A; readonly amount: Amount.Amount; readonly left: Amount.Amount }> => {
  const isOwn = (lot: Pick<Lot, "correctionId">) => lot.correctionId === note;
  const [, parts] = Array.mapAccum(changes, Array.empty<Lot>(), (lots, change) => {
    const { amount, correctionId, id } = change;
    const isMeant = (lot: Lot) => correctionId !== null && lot.correctionId === correctionId;
    const inTurn = [...Array.filter(lots, isMeant), ...Array.filter(lots, (lot) => !isMeant(lot))];
    const [, used] = Array.mapAccum(inTurn, Amount.max(Amount.zero, Amount.negate(amount)), (wanted, lot) => {
      const part = Amount.min(wanted, lot.left);
      return [Amount.subtract(wanted, part), { ...lot, left: Amount.subtract(lot.left, part), part }];
    });
    const came = amount > 0 ? [{ id, correctionId, left: amount, part: Amount.negate(amount) }] : [];
    const all = [...used, ...came];
    const own = Array.filter(all, isOwn);
    return [
      Array.sort(
        Array.filter(all, ({ left }) => left > 0),
        byAge,
      ),
      {
        change,
        amount: Amount.negate(Amount.sumAll(Array.map(own, Struct.get("part")))),
        left: Amount.sumAll(Array.map(own, Struct.get("left"))),
      },
    ];
  });
  return Array.filter(parts, ({ amount }) => amount !== 0);
};

/** How the credit has changed that a note has given the account. */
export const usesOf = Effect.fn("CreditRefunds.usesOf")(function* (note: CorrectionId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const changes = yield* read.query.creditEntries.findMany({
    columns: { id: true, amount: true, correctionId: true },
    where: { customerId: customer.id },
    orderBy: { id: "asc" },
  });
  return partsOf(note, changes);
});

/** The payments to which credit of a note can go back now, and how much of it to each. */
export const waysFor = Effect.fn("CreditRefunds.waysFor")(function* ({
  id,
  invoiceId,
}: Pick<typeof tables.corrections.$inferSelect, "id" | "invoiceId">) {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  if (!settings.creditPaidOut) return [];
  const left = Array.match(yield* usesOf(id), {
    onEmpty: () => Amount.zero,
    onNonEmpty: (uses) => Array.lastNonEmpty(uses).left,
  });
  const amount = Amount.min(left, customer.credit);
  return amount > 0 ? (yield* Payments.waysBack({ id: invoiceId }, amount)).provider : [];
});

/** Each asks a payment provider. */
const often: Limits.Limit = { limit: 10, window: "1 hour" };

/** Has the credit of a note go back to what its invoice was paid with, as far as it is still there. */
export const order = Effect.fn("CreditRefunds.order")(function* (id: CorrectionId) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const note = yield* asked(
    writer.query.corrections.findFirst({
      where: { id, kind: "credit_note", invoice: { customerId: customer.id } },
      with: { invoice: { columns: { id: true, number: true } } },
    }),
  );
  if (!settings.creditPaidOut) return yield* Ledger.refuse("credit_not_paid_out");
  yield* Limits.allow(["credit refund", customer.id], often);
  const ways = yield* waysFor(note);
  if (Array.isReadonlyArrayEmpty(ways)) return yield* Ledger.refuse("credit_not_there");
  yield* Effect.forEach(
    ways,
    ({ amount, payment }) =>
      Effect.flatMap(Ledger.holdCredit(note, payment, amount), (entryId) => refundCredit(entryId, note.invoiceId)),
    { discard: true },
  );
  return yield* auditAccount({
    _tag: "CreditSentBack",
    ...Ledger.reference(note.invoice),
    note: note.number,
    amount: yield* accountMoney(Amount.sumAll(Array.map(ways, Struct.get("amount")))),
  });
});

/** Gives credit that was held back to its customer, as its refund was refused. */
const release = Effect.fnUntraced(function* (entryId: CreditEntryId) {
  const { entry } = yield* inquiry(
    Database.use(({ read }) =>
      asked(
        read.query.creditRefunds.findFirst({
          where: { entryId },
          with: { entry: { columns: { customerId: true } } },
        }),
      ),
    ),
  );
  yield* operation(
    withAccount(entry.customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { creditRefunds } = tables;
        const held = yield* writer.query.creditEntries.findFirst({
          where: { id: entryId, refund: { outcome: { isNull: true } } },
          with: { correction: { with: { invoice: { columns: { id: true, number: true } } } } },
        });
        // A notice of the provider may have booked it meanwhile.
        if (held === undefined || held.correction === null) return;
        const { id: correctionId, invoice, number: note } = held.correction;
        const amount = Amount.negate(held.amount);
        yield* writer.update(creditRefunds).set({ outcome: "refused" }).where(eq(creditRefunds.entryId, entryId));
        yield* Ledger.grant(amount, { _tag: "PayoutReturned" }, { correctionId });
        yield* auditAccount({
          _tag: "CreditNotSentBack",
          ...Ledger.reference(invoice),
          note,
          amount: yield* accountMoney(amount),
        });
      }),
    ),
  );
});

const isSilent = (error: unknown) => Schema.is(ModuleError)(error) && error.reason === "Unreachable";

/**
 * Asks the payment provider for a refund of credit that is held. One that does not answer is asked again later, and
 * finds the same refund then. What it or the books refuse stays credit, and staff learn why.
 */
export const carryOut = Effect.fn("CreditRefunds.carryOut")(function* ({
  entryId,
}: Pick<Extract<Job, { readonly _tag: "RefundCredit" }>, "entryId">) {
  yield* Payments.refundHeld(entryId).pipe(
    Effect.tapError((error) => (isSilent(error) ? Effect.void : release(entryId))),
  );
});
