/**
 * Gives the programs for accounting the documents that they are to get. They go one after the other, the oldest first, so
 * that a program gets no more at once than it takes. First the program is told who pays, and then of the document. What it
 * refuses, or could not be told for hours, is given up, which tells the staff, who have it done again.
 */
import { and, eq, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Function, Option, Schema, Stream, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { Refused } from "#domain/Errors";
import type { SubmissionId } from "#domain/Ids";
import type { BookkeeperName } from "#domain/Modules";
import { grants } from "#domain/Permission";
import type * as Rate from "#domain/Rate";
import { type EarlierDocuments, mostSubmitted, type SubmittedDocuments } from "#domain/Submissions";
import { WebAddress } from "#domain/Text";

import { dayIn, documents } from "./Books.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Documents from "./documents/Documents.ts";
import * as Failures from "./Failures.ts";
import { payerOf } from "./Issuing.ts";
import { submit as offer } from "./Jobs.ts";
import * as Modules from "./Modules.ts";
import type { Bill, Buyer } from "./modules/Bookkeeper.ts";
import { asked, audit, inquiry, known, Office, operation, present } from "./Operation.ts";
import { ofName } from "./Reference.ts";
import { self } from "./Staff.ts";
import * as Submissions from "./Submissions.ts";

const { submissions } = tables;

const find = (id: SubmissionId) =>
  Database.use(({ read }) =>
    asked(
      read.query.submissions.findFirst({
        where: { id },
        with: { invoice: { with: { customer: { with: { money: true } } } }, correction: true },
      }),
    ),
  );
type Found = Effect.Success<ReturnType<typeof find>>;

/** The document that a submission is about, by its kind and its number. */
const documentOf = ({
  correction,
  invoice,
}: Pick<Found, "correction"> & { readonly invoice: { readonly number: string | null } }) =>
  correction === null
    ? { kind: "invoice" as const, number: invoice.number ?? "" }
    : { kind: correction.kind, number: correction.number };

/** The number of the document that a submission is about, by which staff know it. */
export const numberOf = (id: SubmissionId) => Effect.map(find(id), (found) => documentOf(found).number);

const Charged = Schema.Struct({
  charges: Schema.Struct({
    total: Amount.Amount,
    tax1: Amount.Amount,
    tax2: Amount.Amount,
    funds: Amount.Amount,
    untaxed: Amount.Amount,
  }),
});

const decodeCharged = Schema.decodeUnknownEffect(Charged);

/** What a document says in amounts. Those of a credit note are negative in the books, and have no sign on the document. */
const chargesOf = Effect.fnUntraced(function* ({ correction, correctionId, invoiceId }: Found) {
  const { stream } = yield* Database;
  const rows = yield* Stream.runCollect(
    stream(sql`with ${documents(null)}
      select jsonb_build_object('total', total, 'tax1', tax1, 'tax2', tax2, 'funds', funds, 'untaxed', untaxed) as charges
      from documents where id = ${correctionId ?? invoiceId}`),
  );
  const row = yield* known(Effect.succeed(rows[0]));
  const { funds, tax1, tax2, total, untaxed } = (yield* Effect.orDie(decodeCharged(row))).charges;
  const told = correction?.kind === "credit_note" ? Amount.negate : Function.identity<Amount.Amount>;
  return { total: told(total), tax1: told(tax1), tax2: told(tax2), funds: told(funds), untaxed: told(untaxed) };
});

const taxOf = (rate: Rate.Rate, amount: Amount.Amount) => ({ percent: rate / 1000, amount });

/** What a program is told of a document. What is taxed at no rate at all is sold without taxes. */
const billOf = Effect.fnUntraced(function* (found: Found) {
  const { correction, invoice } = found;
  const { funds, tax1, tax2, total, untaxed } = yield* chargesOf(found);
  const taxes = Array.filter(
    [taxOf(invoice.tax1Rate, tax1), taxOf(invoice.tax2Rate, tax2)],
    ({ amount }) => amount !== 0,
  );
  const rest = Amount.subtract(total, Amount.sumAll([tax1, tax2, funds, untaxed]));
  const isTaxed = invoice.reverseCharge || Array.isReadonlyArrayNonEmpty(taxes);
  return {
    ...documentOf(found),
    corrects: correction === null ? null : invoice.number,
    issuedOn: correction?.issuedOn ?? (yield* known(Effect.succeed(invoice.issuedOn ?? undefined))),
    dueOn: correction === null ? invoice.dueAsIssued : null,
    currency: Struct.pick(invoice.customer.money, ["code", "decimals"]),
    total,
    taxed: isTaxed ? rest : Amount.zero,
    taxes,
    untaxed: isTaxed ? untaxed : Amount.sum(untaxed, rest),
    advance: funds,
    isReverseCharge: invoice.reverseCharge,
    seller: invoice.seller.country,
    buyer: invoice.buyer.country,
  } satisfies Omit<Bill, "file">;
});

/** Whoever pays for the account now. Of one that was erased only that is known which its documents say. */
const buyerOf = Effect.fnUntraced(function* ({ invoice: { buyer, customer: stored } }: Found) {
  return yield* Option.match(yield* Effect.option(present(stored)), {
    onNone: () =>
      Effect.succeed<Buyer>({
        id: stored.id,
        ...Struct.pick(buyer, ["name", "company", "taxId"]),
        email: null,
        phone: null,
        where: null,
      }),
    onSome: (customer) =>
      Effect.map(payerOf(customer), (payer): Buyer => ({
        id: customer.id,
        ...Struct.pick(payer, ["name", "company", "taxId"]),
        where: payer.address,
        email: customer.email,
        phone: customer.phone,
      })),
  });
});

/** By what a program knows whoever pays for an account, as it has answered the last time. */
const knownAs = Effect.fnUntraced(function* ({ bookkeeper, invoice: { customerId } }: Found) {
  const { read } = yield* Database;
  const last = yield* read.query.submissions.findFirst({
    where: { bookkeeper, customer: { isNotNull: true }, invoice: { customerId } },
    columns: { customer: true },
    orderBy: { id: "desc" },
  });
  return last?.customer ?? null;
});

const change = (id: SubmissionId, what: Partial<typeof submissions.$inferInsert>) =>
  Writer.use((writer) => writer.update(submissions).set(what).where(eq(submissions.id, id)));

/** Has a program get a document, unless it has it. */
export const submit = Effect.fn("Bookkeeping.submit")(function* (id: SubmissionId) {
  const found = yield* inquiry(find(id));
  const { bookkeeper, correction, invoice, invoiceId, state } = found;
  if (state === "entered") return;
  const { bill, buyer, knownBefore } = yield* inquiry(
    Effect.all({ bill: billOf(found), buyer: buyerOf(found), knownBefore: knownAs(found) }),
  );
  const program = yield* Modules.chosen("bookkeeper", bookkeeper);
  const concern = { customerId: invoice.customerId, matters: [{ _tag: "Invoice", id: invoiceId }] } as const;
  const customer = yield* program
    .customer(buyer, knownBefore)
    .pipe(Modules.logged(bookkeeper, "customer", bill.number, concern));
  // Whoever is known there now is not made once more if the document has to be tried again.
  yield* operation(change(id, { customer }));
  const file = yield* inquiry(
    correction === null ? Documents.invoicePdf(invoiceId) : Documents.correctionPdf(correction.id),
  );
  const { address } = yield* program
    .enter({ ...bill, file: Struct.pick(file, ["name", "content"]) }, customer)
    .pipe(Modules.logged(bookkeeper, "enter", bill.number, concern));
  const label = yield* Modules.nameOf(bookkeeper);
  yield* operation(
    Effect.gen(function* () {
      const { now } = yield* Office;
      yield* change(id, {
        state: "entered",
        // What comes from outside becomes a link only if it is one.
        address: Option.getOrNull(Schema.decodeUnknownOption(WebAddress)(address)),
        settledAt: now,
      });
      yield* audit(
        {
          _tag: "DocumentSubmitted",
          invoiceId,
          invoice: invoice.number ?? "",
          correction: correction === null ? null : Struct.pick(correction, ["kind", "number"]),
          program: label,
        },
        invoice.customerId,
      );
    }),
  );
});

/** Notes that a program did not get a document, which staff read of among the failed jobs. */
export const giveUp = Effect.fn("Bookkeeping.giveUp")(function* (id: SubmissionId) {
  const { now } = yield* Office;
  yield* change(id, { state: "failed", settledAt: now });
});

/** So many documents of a program are ordered at once. The others wait for their turn. */
const atOnce = 20;

/** Orders the next documents of each program that is in use. What is ordered already is not ordered again. */
export const orderNext = operation(
  Effect.gen(function* () {
    const { read } = yield* Database;
    yield* Effect.forEach(
      yield* Modules.bookkeepersInUse,
      Effect.fnUntraced(function* ({ name }) {
        const next = yield* read.query.submissions.findMany({
          where: { bookkeeper: name, state: "waiting" },
          columns: { id: true, invoiceId: true },
          orderBy: { id: "asc" },
          limit: atOnce,
        });
        yield* Effect.forEach(next, ({ id, invoiceId }) => offer(id, invoiceId), { discard: true });
      }),
      { discard: true },
    );
  }),
).pipe(Effect.withSpan("Bookkeeping.orderNext"));

/** Has a program get the documents that it lacks since a day, and answers how many these are. */
export const submitEarlier = Effect.fn("Bookkeeping.submitEarlier")(function* (
  name: BookkeeperName,
  { since }: EarlierDocuments,
) {
  const program = yield* Effect.fromOption(
    Array.findFirst(yield* Modules.bookkeepersInUse, (one) => one.name === name),
    () => new Refused({ rule: "module_unavailable" }),
  );
  const ordered = yield* Submissions.orderSince(program, since);
  if (Array.isReadonlyArrayNonEmpty(ordered)) {
    yield* Failures.settleFor(ordered);
    yield* audit({
      _tag: "EarlierDocumentsSubmitted",
      program: yield* Modules.nameOf(name),
      since,
      count: ordered.length,
    });
  }
  return ordered.length;
});

/** What a program has got, for those who may see invoices. */
export const submittedTo = Effect.fn("Bookkeeping.submittedTo")(function* (bookkeeper: BookkeeperName) {
  const { permissions } = yield* self;
  if (!grants(permissions, "billing")) return null;
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const of = (state: SubmittedDocuments["latest"][number]["state"]) =>
    and(eq(submissions.bookkeeper, bookkeeper), eq(submissions.state, state));
  const settledOn = dayIn(submissions.settledAt, DateTime.zoneToString(settings.timeZone));
  const latest = yield* read.query.submissions.findMany({
    where: { bookkeeper, settledAt: { isNotNull: true } },
    with: { invoice: { columns: { number: true }, with: { customer: ofName } }, correction: true },
    orderBy: { settledAt: "desc", id: "desc" },
    limit: mostSubmitted,
  });
  return {
    waiting: yield* read.$count(submissions, of("waiting")),
    failed: yield* read.$count(submissions, of("failed")),
    entered: yield* read.$count(
      submissions,
      and(of("entered"), sql`${settledOn} >= ${CalendarDate.startOfMonth(today)}::date`),
    ),
    latest: Array.flatMap(latest, ({ correction, invoice, settledAt, ...one }) =>
      settledAt === null
        ? []
        : [
            {
              ...Struct.pick(one, ["id", "invoiceId", "state", "address"]),
              ...documentOf({ correction, invoice }),
              customer: invoice.customer,
              settledAt,
            },
          ],
    ),
  } satisfies SubmittedDocuments;
});
