/**
 * Transfers that customers make by themselves: where the money goes, and that it is on its way, which only they know
 * until staff see it on the account.
 */
import { Array, Effect, Option, Predicate, Struct } from "effect";

import type { BankTransfer } from "#domain/BankTransfers";
import * as CalendarDate from "#domain/CalendarDate";
import { NotFound } from "#domain/Errors";
import type { PayableId } from "#domain/Ids";
import type { GatewayName } from "#domain/Modules";
import { partsOf } from "#localization/Transfers";

import { Database } from "./database/Database.ts";
import * as Holds from "./Holds.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import * as Modules from "./Modules.ts";
import { Account, accountMoney, known, Office } from "./Operation.ts";
import * as OwnAccount from "./OwnAccount.ts";
import * as Payables from "./Payables.ts";
import * as Payments from "./Payments.ts";
import { invoiceName } from "./Reference.ts";
import * as Services from "./Services.ts";

type Invoices = Array.NonEmptyReadonlyArray<Ledger.Invoice>;

/** What is paid, and what of it is announced already. Both are of one reading, as customers announce at any moment. */
const subjectOf = Effect.fnUntraced(function* (id: PayableId) {
  const { customer } = yield* Account;
  const invoices = yield* Payables.invoicesOf(id, customer.id);
  return { id, invoices, announced: Array.filter(invoices, ({ hold }) => hold?._tag === "Transfer") };
});
type Subject = Effect.Success<ReturnType<typeof subjectOf>>;

/**
 * What the operator says to whoever pays in this way, if nobody but the customer does anything for it. Whoever has
 * announced a transfer can read it again, even if the way is not offered any more.
 */
const instructionsOf = Effect.fnUntraced(function* ({ announced, id }: Subject, gateway: GatewayName) {
  const { customer } = yield* Account;
  if (!Array.some(announced, ({ hold }) => hold?._tag === "Transfer" && hold.gateway === gateway)) {
    yield* Payments.holdTo({ customerId: customer.id, id }, gateway);
  }
  const opened = yield* Modules.gateway(gateway);
  return "instructions" in opened ? opened.instructions : yield* new NotFound();
});

/**
 * The last day on which the money for each of some invoices is waited for: the one that was named before, or else so many
 * days from now as the operator gives, but not before the invoice is due. Nothing if that is over for one of them, or if
 * the operator waits for none.
 */
const lastDaysOf = Effect.fnUntraced(function* ({ payee }: Pick<BankTransfer, "payee">, invoices: Invoices) {
  const { settings, today } = yield* Office;
  const { transferDays } = settings;
  // Nobody announces that they come to the shop, or whatever else the instructions ask for without an account.
  if (payee === null || transferDays === null) return null;
  const fresh = CalendarDate.addDays(today, transferDays);
  const awaited = Array.map(invoices, (invoice) => ({
    invoice,
    until: invoice.transferUntil ?? CalendarDate.max(fresh, invoice.dueOn),
  }));
  return Array.every(awaited, ({ until }) => until >= today) ? awaited : null;
});

const viewOf = Effect.fnUntraced(function* (subject: Subject, gateway: GatewayName) {
  const { announced, id } = subject;
  const { payee, text } = yield* instructionsOf(subject, gateway);
  const way = yield* known(Effect.map(Payments.seen([gateway]), ([found]) => found));
  const isAnnounced = Array.isReadonlyArrayNonEmpty(announced);
  const invoices = isAnnounced ? announced : yield* Payables.openAmong(subject.invoices);
  const owed = yield* accountMoney(Payables.balanceOf(invoices));
  const converted = yield* Payments.conversionOf(id, gateway, owed);
  const awaited = yield* lastDaysOf({ payee }, invoices);
  const { read } = yield* Database;
  const isBilled = { lines: { invoiceId: { in: Array.map(invoices, Struct.get("id")) } } } as const;
  const stopped = yield* read.query.services.findMany({
    where: { status: "suspended", OR: [isBilled, { addons: { ...isBilled, product: { suspendsParent: true } } }] },
    columns: { status: true, suspension: true },
  });
  return {
    id,
    way,
    payee,
    text,
    amount: Option.match(converted, { onNone: () => owed, onSome: Struct.get("taken") }),
    owed,
    reference: Payables.nameOf(invoices),
    invoices: Array.map(invoices, (invoice) => ({
      ...invoiceName(invoice),
      number: Ledger.nameOf(invoice),
      balance: { ...owed, amount: Ledger.balanceOf(invoice) },
    })),
    isAnnounced,
    waitsUntil:
      awaited === null
        ? null
        : Array.reduce(awaited, awaited[0].until, (first, { until }) => CalendarDate.min(first, until)),
    isSuspended: Array.some(stopped, Services.isSuspendedOverdue),
  } satisfies BankTransfer;
});

/** What the customer needs to know to make a transfer, or to look up what they have done. */
export const view = Effect.fn("BankTransfers.view")(function* (id: PayableId, gateway: GatewayName) {
  return yield* viewOf(yield* subjectOf(id), gateway);
});

/**
 * The transfer that is waited for if nobody does anything else: the one that was announced, or else one in the way that
 * was chosen, or the first that is offered if none was. Nothing if that is another way, or if something is charged by
 * itself, as it would be paid twice.
 */
export const expected = Effect.fn("BankTransfers.expected")(
  function* (id: PayableId) {
    const { customer } = yield* Account;
    const subject = yield* subjectOf(id);
    const [announced] = subject.announced;
    if (announced?.hold?._tag === "Transfer") return yield* viewOf(subject, announced.hold.gateway);
    const invoices = yield* Payables.openAmong(subject.invoices);
    const charges = yield* Effect.forEach(invoices, Payments.chargeOf);
    if (Array.some(charges, Predicate.isNotNull)) return yield* new NotFound();
    const chosen = invoices[0].gateway ?? customer.gateway;
    const offered = yield* Payments.offeredFor(customer, invoices, Payables.balanceOf(invoices));
    const ways = Array.filter(offered, (way) => way === chosen);
    const [way] = yield* OwnAccount.sentTo(Array.isReadonlyArrayEmpty(ways) ? offered : ways);
    return way === undefined ? yield* new NotFound() : yield* viewOf(subject, way);
  },
  Effect.asSome,
  // There is none if the rules forbid it, or if the way cannot be opened. If the database does not answer, nobody knows.
  Effect.catchTags({
    ModuleError: () => Effect.succeedNone,
    NotFound: () => Effect.succeedNone,
    Refused: () => Effect.succeedNone,
  }),
);

/** What stands on a transfer, for those who read beside it what they owe: how much only if that is in another currency. */
export const rowsOf = (
  {
    amount,
    owed,
    payee,
    reference,
  }: Pick<BankTransfer, "payee" | "reference"> & Partial<Pick<BankTransfer, "amount" | "owed">>,
  wording: Parameters<typeof partsOf>[1],
) =>
  Array.map(
    partsOf(
      {
        payee,
        reference,
        amount: amount === undefined || amount.currency.code === owed?.currency.code ? null : amount,
      },
      wording,
    ),
    ({ name, text }) => ({ label: name, value: text }),
  );

/** Leaves the invoices alone for some days, as their customer says that they have sent the money. */
export const announce = Effect.fn("BankTransfers.announce")(function* (id: PayableId, gateway: GatewayName) {
  const { customer } = yield* Account;
  yield* Limits.allow(["transfer", customer.id], { limit: 30, window: "1 hour" });
  const subject = yield* subjectOf(id);
  const instructions = yield* instructionsOf(subject, gateway);
  const invoices = yield* Payables.openAmong(subject.invoices);
  const awaited = yield* lastDaysOf(instructions, invoices);
  if (Predicate.isNull(awaited)) return yield* Ledger.refuse("transfer_not_awaited");
  return yield* Effect.forEach(awaited, ({ invoice, until }) => Holds.expect(invoice, { gateway, until }), {
    discard: true,
  });
});

/** Takes back what the customer has announced. */
export const withdraw = Effect.fn("BankTransfers.withdraw")(function* (id: PayableId) {
  const { announced } = yield* subjectOf(id);
  yield* Effect.forEach(announced, (invoice) => Holds.release(invoice.id), { discard: true });
});
