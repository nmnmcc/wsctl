/**
 * What staff do with the debits that wsctl has gathered: they make a file of those that are due, hand it in at the bank of
 * the operator, and note which came back. What was handed in is in the books on the day on which the bank takes it.
 */
import { and, eq, inArray, isNotNull, isNull, lt, notExists, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Number, Option, Record, Redacted, Stream, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { bankDay, bankDayBefore } from "#domain/BankDays";
import { addDays, addMonths, type CalendarDate, dayOfMonth, max } from "#domain/CalendarDate";
import type {
  DebitEntry,
  DebitFileEntry,
  DebitFileFilter,
  DebitFilter,
  DebitReturn,
  DebitsWaiting,
  NewDebitFile,
} from "#domain/Debits";
import type { DisputeCause } from "#domain/Disputes";
import type { DebitFileId, DebitId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import type { FailureCause } from "#domain/Payments";

import { actingAdmin } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after } from "./database/Search.ts";
import * as Debits from "./Debits.ts";
import * as Sepa from "./documents/Sepa.ts";
import * as Holds from "./Holds.ts";
import { exclusively } from "./Lease.ts";
import * as Ledger from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import type { Event } from "./modules/Gateway.ts";
import { asked, audit, first, inquiry, known, Office, office, operation, withAccount } from "./Operation.ts";
import * as Payables from "./Payables.ts";
import * as Payments from "./Payments.ts";
import { ofName } from "./Reference.ts";
import * as Tokens from "./security/Tokens.ts";
import { Vault } from "./security/Vault.ts";

const { debitFiles, debits, mandates } = tables;

type Debit = typeof debits.$inferSelect;
type File = typeof debitFiles.$inferSelect;

const totalOf = (those: ReadonlyArray<Pick<Debit, "amount">>) =>
  Debits.inEuros(Amount.sumAll(Array.map(those, Struct.get("amount"))));

const stateOf = ({ collectedAt, handedInAt }: Pick<File, "collectedAt" | "handedInAt">) => {
  if (collectedAt !== null) return "collected";
  return handedInAt === null ? "made" : "handedIn";
};

const readsFile = { with: { debits: { columns: { amount: true, returned: true } } } } as const;

const entryOf = ({
  debits: those,
  ...file
}: File & { readonly debits: ReadonlyArray<Pick<Debit, "amount" | "returned">> }): DebitFileEntry => ({
  ...Struct.pick(file, ["id", "name", "gateway", "day", "handInBy", "madeAt"]),
  count: those.length,
  total: totalOf(those),
  returned: totalOf(Array.filter(those, ({ returned }) => returned !== null)),
  state: stateOf(file),
});

/** The files, the latest first. */
export const files = Effect.fn("DebitFiles.files")(function* (asking: DebitFileFilter) {
  const { read } = yield* Database;
  const found = yield* read.query.debitFiles.findMany({
    ...readsFile,
    where: { id: after(asking.before) },
    orderBy: { id: "desc" },
    limit: oneMore(asking),
  });
  return pageOf(Array.map(found, entryOf), asking);
});

export const view = Effect.fn("DebitFiles.view")(function* (id: DebitFileId) {
  const { read } = yield* Database;
  return entryOf(yield* asked(read.query.debitFiles.findFirst({ ...readsFile, where: { id } })));
});

/** Debits, the latest first. */
export const list = Effect.fn("DebitFiles.list")(function* (asking: DebitFilter) {
  const { before, file: fileId, state } = asking;
  const { read } = yield* Database;
  const found = yield* read.query.debits.findMany({
    where: {
      id: after(before),
      ...(fileId === undefined ? {} : { fileId }),
      ...(state === undefined ? {} : { state }),
    },
    with: {
      customer: ofName,
      mandate: { columns: { ending: true, reference: true } },
      file: { columns: { id: true, name: true } },
    },
    orderBy: { id: "desc" },
    limit: oneMore(asking),
  });
  const invoices = yield* Payables.namesOf(Array.map(found, Struct.get("payableId")));
  return pageOf(
    Array.map(found, ({ amount, customer, file, id, mandate, payableId, ...debit }): DebitEntry => ({
      ...Struct.pick(debit, ["dueOn", "state", "returned"]),
      id,
      reference: Debits.referenceOf(id),
      customer,
      invoices: invoices(payableId),
      amount: Debits.inEuros(amount),
      account: mandate?.ending ?? "",
      mandate: mandate?.reference ?? "",
      file,
    })),
    asking,
  );
});

/** The first day on which a bank can take money of which it learns today. */
const earliestAfter = (today: CalendarDate) => bankDay(today, 1);

/** What waits for a file in each way to pay, those that are due first before the others. */
export const waiting = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const found = yield* read.query.debits.findMany({
    where: { state: "waiting" },
    columns: { gateway: true, amount: true, dueOn: true },
    orderBy: { dueOn: "asc", id: "asc" },
  });
  const earliest = earliestAfter(today);
  return Array.map(Record.values(Array.groupBy(found, Struct.get("gateway"))), (those): DebitsWaiting => ({
    gateway: those[0].gateway,
    count: those.length,
    total: totalOf(those),
    dueOn: those[0].dueOn,
    day: max(earliest, those[0].dueOn),
  }));
}).pipe(Effect.withSpan("DebitFiles.waiting"));

/** Has a debit go on from where it stands. Answers whether it stood there. */
const move = Effect.fnUntraced(function* (
  id: DebitId,
  from: ReadonlyArray<Debit["state"]>,
  to: Partial<Pick<Debit, "returned" | "state">>,
) {
  const writer = yield* Writer;
  const moved = yield* writer
    .update(debits)
    .set(to)
    .where(and(eq(debits.id, id), inArray(debits.state, [...from])))
    .returning({ id: debits.id });
  return Array.isReadonlyArrayNonEmpty(moved);
});

/** Whether a payment is still wanted: that much is still owed for what it is for. */
const isOwed = Effect.fnUntraced(function* ({
  amount,
  customerId,
  payableId,
}: Pick<Debit, "amount" | "customerId" | "payableId">) {
  const invoices = yield* Payables.invoicesOf(payableId, customerId).pipe(
    Effect.catchTag("NotFound", () => Effect.succeed([])),
  );
  return Payables.balanceOf(Array.filter(invoices, ({ status }) => status === "unpaid")) >= amount;
});

/** Why a debit is not to be taken any more, if it is not. */
const staleness = Effect.fnUntraced(function* (
  debit: Debit & { readonly mandate: Pick<typeof mandates.$inferSelect, "endedAt"> | null },
) {
  if (debit.mandate === null || debit.mandate.endedAt !== null) {
    return Option.some({ reason: "There is no mandate for this account any more.", cause: "closed" as const });
  }
  return (yield* isOwed(debit)) ? Option.none() : Option.some({ reason: "Less is owed than was to be taken." });
});

/**
 * Leaves out what is not to be taken any more, as it was paid in another way or the mandate is over. Whoever still owes
 * something is told that it was not taken.
 */
const sift = Effect.fnUntraced(function* ({ day, gateway }: NewDebitFile) {
  const due = yield* inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const found = yield* read.query.debits.findMany({
        where: { gateway, state: "waiting", dueOn: { lte: day } },
        with: { mandate: { columns: { endedAt: true } } },
      });
      return yield* Effect.forEach(found, (debit) => Effect.map(staleness(debit), (why) => ({ debit, why })));
    }),
  );
  yield* Effect.forEach(
    due,
    Effect.fnUntraced(function* ({ debit: { id, payableId }, why }) {
      if (Option.isNone(why)) return;
      yield* Payments.hear(gateway, {
        _tag: "Failed",
        payableId,
        reference: Debits.referenceOf(id),
        ...why.value,
      });
      yield* operation(move(id, ["waiting"], { state: "dropped" }));
    }),
    { discard: true },
  );
});

/** The day tells it to people, and the rest to the bank. */
const nameFor = (day: CalendarDate) =>
  Effect.map(
    Tokens.text(4, Tokens.lettersAndDigits),
    (rest) => `DD-${String.replaceAll("-", "")(day)}-${String.toUpperCase(rest)}`,
  );

/** Makes a file of all that is due by a day, on which the bank then takes it. */
export const make = Effect.fn("DebitFiles.make")(function* (wanted: NewDebitFile) {
  const { day, gateway } = wanted;
  const terms = yield* Debits.termsOf(yield* Modules.gateway(gateway));
  yield* sift(wanted);
  return yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now, today } = yield* Office;
      if (day < earliestAfter(today) || bankDay(day, 0) !== day) return yield* Ledger.refuse("debit_day_closed");
      const due = yield* writer
        .select({
          id: debits.id,
          amount: debits.amount,
          customerId: debits.customerId,
          mandateId: debits.mandateId,
          payableId: debits.payableId,
        })
        .from(debits)
        .where(and(eq(debits.gateway, gateway), eq(debits.state, "waiting"), sql`${debits.dueOn} <= ${day}`))
        .for("update");
      if (Array.isReadonlyArrayEmpty(due)) return yield* Ledger.refuse("debits_nothing_due");
      const file = yield* known(
        first(
          writer
            .insert(debitFiles)
            .values({
              name: yield* nameFor(day),
              gateway,
              creditor: terms.creditor,
              day,
              handInBy: bankDayBefore(day),
              madeAt: now,
              adminId: yield* actingAdmin,
            })
            .returning(),
        ),
      );
      yield* writer
        .update(debits)
        .set({ state: "filed", fileId: file.id })
        .where(inArray(debits.id, Array.map(due, Struct.get("id"))));
      const used = Array.filter(Array.map(due, Struct.get("mandateId")), (id) => id !== null);
      yield* writer.update(mandates).set({ lastUsedOn: day }).where(inArray(mandates.id, used));
      // The file may be of a later day than the customers were told.
      yield* Effect.forEach(
        due,
        ({ customerId, id, payableId }) =>
          Effect.flatMap(Payables.invoicesOf(payableId, customerId), (invoices) =>
            Holds.extend(invoices, { gateway, reference: Debits.referenceOf(id) }, addDays(day, Debits.settlesIn)),
          ),
        { discard: true },
      );
      yield* audit({ _tag: "DebitFileMade", name: file.name, count: due.length, amount: totalOf(due) });
      return file.id;
    }),
  );
});

/** The file as the bank takes it. It says the same whenever it is asked for. */
export const content = Effect.fn("DebitFiles.content")(function* (id: DebitFileId) {
  const { read } = yield* Database;
  const vault = yield* Vault;
  const file = yield* asked(
    read.query.debitFiles.findFirst({
      where: { id },
      with: { debits: { with: { mandate: true }, orderBy: { id: "asc" } } },
    }),
  );
  const collections = yield* Effect.forEach(file.debits, ({ amount, id: debitId, mandate, text }) =>
    mandate === null
      ? Effect.succeedNone
      : Effect.map(vault.open("payment", mandate.number), (number) =>
          Option.some({
            ...Struct.pick(mandate, ["address", "holder"]),
            number: Redacted.value(number),
            mandate: mandate.reference,
            signedOn: DateTime.formatIsoDateUtc(mandate.signedAt),
            reference: Debits.referenceOf(debitId),
            amount: Debits.inEuros(amount),
            text,
          }),
        ),
  );
  const { creditor, day, madeAt, name } = file;
  return {
    name: `${name}.xml`,
    type: "application/xml; charset=utf-8",
    content: Stream.encodeText(
      Stream.succeed(Sepa.collection({ id: name, at: madeAt, on: day, creditor }, Array.getSomes(collections))),
    ),
  };
});

/** A file that somebody changes. */
const locked = (id: DebitFileId) =>
  Writer.use((writer) => asked(first(writer.select().from(debitFiles).where(eq(debitFiles.id, id)).for("update"))));

/** Notes that a file is with the bank. On its day the money is entered into the books. */
export const handIn = Effect.fn("DebitFiles.handIn")(function* (id: DebitFileId) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const file = yield* locked(id);
  if (file.handedInAt !== null) return;
  yield* writer.update(debitFiles).set({ handedInAt: now }).where(eq(debitFiles.id, id));
  yield* audit({ _tag: "DebitFileHandedIn", name: file.name });
});

/** Takes a file back that the bank never got. What was in it waits for another one. */
export const withdraw = Effect.fn("DebitFiles.withdraw")(function* (id: DebitFileId) {
  const writer = yield* Writer;
  const file = yield* locked(id);
  if (file.handedInAt !== null) return yield* Ledger.refuse("debit_file_handed_in");
  yield* writer.update(debits).set({ state: "waiting", fileId: null }).where(eq(debits.fileId, id));
  yield* writer.delete(debitFiles).where(eq(debitFiles.id, id));
  return yield* audit({ _tag: "DebitFileWithdrawn", name: file.name });
});

const debitOf = (id: DebitId) =>
  inquiry(Database.use(({ read }) => asked(read.query.debits.findFirst({ where: { id } }))));

/** Leaves out a debit that waits. What it was for is owed as before. */
export const leaveOut = Effect.fn("DebitFiles.leaveOut")(function* (id: DebitId) {
  const { customerId, payableId } = yield* debitOf(id);
  yield* operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        if (!(yield* move(id, ["waiting"], { state: "dropped" }))) return yield* Ledger.refuse("debit_over");
        const reference = Debits.referenceOf(id);
        const invoices = yield* Payables.invoicesOf(payableId, customerId);
        return yield* Effect.forEach(
          Array.filter(invoices, ({ hold }) => hold?._tag === "Payment" && hold.reference === reference),
          (invoice) => Holds.release(invoice.id),
          { discard: true },
        );
      }),
    ),
  );
});

/** What a debit that came back means for whoever has paid, and for the books if its money was there already. */
const meanings: Readonly<
  Record<
    DebitReturn,
    { readonly said: string; readonly failed: FailureCause; readonly lost: DisputeCause; readonly ends: boolean }
  >
> = {
  funds: { said: "Not enough money on the account", failed: "funds", lost: "debit_returned", ends: false },
  account: { said: "The account takes no debits", failed: "closed", lost: "debit_returned", ends: true },
  mandate: { said: "No mandate", failed: "closed", lost: "unauthorized", ends: true },
  objection: { said: "The holder wanted the money back", failed: "declined", lost: "debit_returned", ends: false },
  other: { said: "Not paid by the bank", failed: "declined", lost: "debit_returned", ends: false },
};

/** Enters what the bank has told of a debit into the books, as that of any other provider. */
const eventOf = (
  { amount, id, payableId }: Pick<Debit, "amount" | "id" | "payableId">,
  reason: DebitReturn,
  wasTaken: boolean,
): Event => {
  const { failed, lost, said } = meanings[reason];
  const reference = Debits.referenceOf(id);
  return wasTaken
    ? {
        _tag: "Disputed",
        payment: reference,
        reference: `${reference}-R`,
        amount: Debits.inEuros(amount),
        reason: said,
        cause: lost,
        state: "lost",
        dueBy: null,
        fee: null,
        takesBack: true,
      }
    : { _tag: "Failed", payableId, reference, reason: said, cause: failed };
};

/** Nobody notes that a debit came back while its money is entered into the books. */
const alone = (id: DebitId) => exclusively(`debit:${id}`);

/** Notes that a debit came back. An account that takes none, or a mandate that is none, is not tried again. */
export const giveBack = Effect.fn("DebitFiles.giveBack")(
  function* (id: DebitId, reason: DebitReturn) {
    const debit = yield* debitOf(id);
    if (debit.state !== "filed" && debit.state !== "taken") return yield* Ledger.refuse("debit_over");
    // Told a second time it changes nothing, so that this can end between the two.
    yield* Payments.hear(debit.gateway, eventOf(debit, reason, debit.state === "taken"));
    yield* operation(move(id, ["filed", "taken"], { state: "returned", returned: reason }));
    if (!meanings[reason].ends || debit.mandateId === null) return undefined;
    yield* operation(Debits.end(debit.mandateId));
    return yield* Payments.hear(debit.gateway, { _tag: "Lapsed", token: Redacted.make(debit.mandateId) });
  },
  (effect, id) => alone(id)(effect),
);

/** The files whose day has come, and whose money is not in the books yet. */
export const dueFiles = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  return yield* read.query.debitFiles.findMany({
    where: { handedInAt: { isNotNull: true }, collectedAt: { isNull: true }, day: { lte: today } },
    with: { debits: { where: { state: "filed" }, with: { mandate: { columns: { ending: true } } } } },
    orderBy: { day: "asc", id: "asc" },
  });
}).pipe(Effect.withSpan("DebitFiles.dueFiles"));

/** Enters the money of a debit into the books, unless it came back in the meantime. */
const take = Effect.fnUntraced(
  function* (id: DebitId, method: string | undefined) {
    const { amount, gateway, payableId, state } = yield* debitOf(id);
    if (state !== "filed") return;
    yield* Payments.hear(gateway, {
      _tag: "Paid",
      payableId,
      reference: Debits.referenceOf(id),
      amount: Debits.inEuros(amount),
      fee: null,
      kept: null,
      ...(method === undefined ? {} : { method }),
    });
    yield* operation(move(id, ["filed"], { state: "taken" }));
  },
  (effect, id) => alone(id)(effect),
);

/** Enters the money of such a file into the books. */
export const collect = Effect.fn("DebitFiles.collect")(function* ({
  debits: those,
  id: fileId,
}: Effect.Success<typeof dueFiles>[number]) {
  yield* Effect.forEach(those, ({ id, mandate }) => take(id, mandate?.ending), { discard: true });
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now } = yield* Office;
      yield* writer.update(debitFiles).set({ collectedAt: now }).where(eq(debitFiles.id, fileId));
    }),
  );
});

/** So many months after its last use somebody may still want to see a mandate, as money can be asked back for thirteen. */
const provableFor = 14;

/**
 * Ends the mandates that nobody has used for so long that they are over, and forgets those that nobody can ask for any more.
 * Answers how many there were.
 */
const tidy = Effect.gen(function* () {
  const { today } = yield* office;
  const ago = (months: number) => addMonths(today, -months, dayOfMonth(today));
  const lastUse = sql`coalesce(${mandates.lastUsedOn}, ${mandates.signedAt}::date)`;
  const unused = yield* inquiry(
    Database.use(({ read }) =>
      read
        .select({ id: mandates.id, gateway: mandates.gateway })
        .from(mandates)
        .where(and(isNull(mandates.endedAt), lt(lastUse, ago(Debits.unusedMonths)))),
    ),
  );
  yield* Effect.forEach(
    unused,
    Effect.fnUntraced(function* ({ gateway, id }) {
      yield* Payments.hear(gateway, { _tag: "Lapsed", token: Redacted.make(id) });
      yield* operation(Debits.end(id));
    }),
    { discard: true },
  );
  const forgotten = yield* operation(
    Writer.use((writer) =>
      writer
        .delete(mandates)
        .where(and(isNotNull(mandates.endedAt), lt(lastUse, ago(provableFor))))
        .returning({ id: mandates.id }),
    ),
  );
  // What was in them went with the accounts of those who paid.
  yield* operation(
    Writer.use((writer) =>
      writer
        .delete(debitFiles)
        .where(notExists(writer.select({ id: debits.id }).from(debits).where(eq(debits.fileId, debitFiles.id)))),
    ),
  );
  return unused.length + forgotten.length;
}).pipe(Effect.withSpan("DebitFiles.tidy"));

/** The files that the bank does not take any more, as nobody has handed them in. */
const missed = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  return yield* read.query.debitFiles.findMany({
    columns: { id: true },
    where: { handedInAt: { isNull: true }, day: { lt: earliestAfter(today) } },
  });
});

/** The files that are to be made now. */
const wanted = Effect.gen(function* () {
  const { today } = yield* Office;
  const day = bankDay(today, Debits.madeAhead);
  return Array.map(
    Array.filter(yield* waiting, ({ dueOn }) => dueOn <= day),
    ({ gateway }): NewDebitFile => ({ gateway, day }),
  );
});

/** How many files there is something to do about today. */
export const due = Effect.gen(function* () {
  return (yield* dueFiles).length + (yield* missed).length + (yield* wanted).length;
}).pipe(Effect.withSpan("DebitFiles.due"));

/**
 * What is done by itself each day: the money of the files that the bank has is entered into the books, what nobody has
 * handed in goes into a new file, and all that is due soon gets one. Answers how many files that were.
 */
export const daily = Effect.gen(function* () {
  const taken = yield* inquiry(dueFiles);
  yield* Effect.forEach(taken, collect, { discard: true });
  const late = yield* inquiry(missed);
  yield* Effect.forEach(late, ({ id }) => operation(withdraw(id)), { discard: true });
  const made = yield* Effect.forEach(yield* inquiry(wanted), (file) =>
    // What was left to take may have been paid in another way.
    Effect.catchTag(Effect.as(make(file), 1), "Refused", () => Effect.succeed(0)),
  );
  yield* tidy;
  return taken.length + late.length + Number.sumAll(made);
}).pipe(Effect.withSpan("DebitFiles.daily"));
