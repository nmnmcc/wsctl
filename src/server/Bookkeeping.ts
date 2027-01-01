/**
 * Gives the programs for accounting the documents that they are to get, and what these got of payments. They go one after the
 * other, the oldest first, so that a program gets no more at once than it takes. First the program is told who pays, then of
 * the document, and then of its payments. What it refuses, or could not be told for hours, is given up, which tells the staff,
 * who have it done again.
 */
import { and, asc, eq, exists, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, Effect, Function, Option, Predicate, Result, Schema, Stream, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { Refused } from "#domain/Errors";
import { CorrectionId, type SubmissionId } from "#domain/Ids";
import type { BookkeeperName } from "#domain/Modules";
import { grants } from "#domain/Permission";
import { type EarlierDocuments, mostSubmitted, type SubmittedDocuments } from "#domain/Submissions";
import { WebAddress } from "#domain/Text";

import { Charging, documents, salesOf } from "./Books.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Documents from "./documents/Documents.ts";
import * as Failures from "./Failures.ts";
import { payerOf } from "./Issuing.ts";
import { submit as offer } from "./Jobs.ts";
import type { Booked } from "./Journal.ts";
import * as Modules from "./Modules.ts";
import type { Buyer } from "./modules/Bookkeeper.ts";
import type { Written } from "./modules/Exporter.ts";
import { among, asked, audit, type Customer, inquiry, known, Office, operation, present } from "./Operation.ts";
import { ofName } from "./Reference.ts";
import { self } from "./Staff.ts";
import * as Submissions from "./Submissions.ts";

const { submissions } = tables;
/** The same table, for the document that a payment is of. */
const entered = alias(submissions, "entered");

const find = (id: SubmissionId) =>
  Database.use(({ read }) =>
    asked(
      read.query.submissions.findFirst({
        where: { id },
        with: {
          invoice: { with: { customer: { with: { money: true } } } },
          correction: true,
          transaction: { with: { struck: { columns: { id: true, reference: true } } } },
        },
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

const decodeCharging = Schema.decodeUnknownEffect(Schema.Struct({ charging: Schema.Struct(Charging) }));

type Charged = Schema.Struct.Type<typeof Charging>;

/** What a document charges, as the books have it. */
const chargedBy = Effect.fnUntraced(function* ({ correctionId, invoiceId }: Found) {
  const { stream } = yield* Database;
  const rows = yield* Stream.runCollect(
    stream(sql`with ${documents(null)}
      select jsonb_build_object('total', total, 'charges', charges, 'funds', funds, 'untaxed', untaxed) as charging
      from documents where id = ${correctionId ?? invoiceId}`),
  );
  const row = yield* known(Effect.succeed(rows[0]));
  return (yield* Effect.orDie(decodeCharging(row))).charging;
});

/** A document with what is known of it: the invoice, and the note if it is one. */
type Document = Pick<Found, "correction" | "invoice">;

/** What a document says in amounts. Those of a credit note are negative in the books, and have no sign on the document. */
const amountsOf = ({ correction }: Document, charging: Charged) => {
  const { second, sold, untaxed } = salesOf(charging);
  const told = correction?.kind === "credit_note" ? Amount.negate : Function.identity<Amount.Amount>;
  return {
    total: told(charging.total),
    funds: told(charging.funds),
    sold: Array.map(sold, ({ net, rate, tax }) => ({
      percent: rate === null ? null : rate / 1000,
      amount: told(net),
      tax: told(tax),
    })),
    second: told(second),
    untaxed: told(untaxed),
  };
};

/** What a program is told of a document. What is taxed at no rate at all is sold without taxes. */
const billOf = Effect.fnUntraced(function* (found: Document, charging: Charged) {
  const { correction, invoice } = found;
  const { funds, second, sold, total, untaxed } = amountsOf(found, charging);
  const [taxed, free] = Array.partition(sold, (part) =>
    invoice.reverseCharge || part.percent !== 0 ? Result.succeed(part) : Result.fail(part),
  );
  const isTaxed = Array.some(taxed, ({ tax }) => tax !== 0);
  const home = invoice.seller.country;
  return {
    ...documentOf(found),
    corrects: correction === null ? null : invoice.number,
    issuedOn: correction?.issuedOn ?? (yield* known(Effect.succeed(invoice.issuedOn ?? undefined))),
    dueOn: correction === null ? invoice.dueAsIssued : null,
    currency: Struct.pick(invoice.customer.money, ["code", "decimals"]),
    total,
    taxed,
    secondTax: second,
    untaxed: Amount.sumAll([untaxed, ...Array.map(free, Struct.get("amount"))]),
    advance: funds,
    isReverseCharge: invoice.reverseCharge,
    // Of an older invoice nobody knows that, unless nobody else could have charged a tax.
    taxedIn: invoice.taxes.taxedIn ?? (isTaxed && invoice.buyer.country === home ? home : null),
    seller: invoice.seller.country,
    buyer: invoice.buyer.country,
  } satisfies Written;
});

/** Whoever pays for an account now. */
export const buyerNow = (customer: Customer) =>
  Effect.map(payerOf(customer), (payer): Buyer => ({
    ...Struct.pick(customer, ["id", "number"]),
    ...Struct.pick(payer, ["name", "company", "taxId"]),
    where: payer.address,
    email: customer.email,
    phone: customer.phone,
  }));

/** The same for a document. Of an account that was erased only that is known which its documents say. */
const buyerOf = Effect.fnUntraced(function* ({ invoice: { buyer, customer: stored } }: Document) {
  return yield* Option.match(yield* Effect.option(present(stored)), {
    onNone: () =>
      Effect.succeed<Buyer>({
        ...Struct.pick(stored, ["id", "number"]),
        ...Struct.pick(buyer, ["name", "company", "taxId"]),
        email: null,
        phone: null,
        where: null,
      }),
    onSome: buyerNow,
  });
});

/** So many documents are read at once. */
const together = 500;

/** The documents among what was booked, as a program is told of them, in the same order. */
export const billsIn = Effect.fn("Bookkeeping.billsIn")(function* (booked: ReadonlyArray<Booked>) {
  const { read } = yield* Database;
  const issued = Array.filterMap(booked, ({ id, what }) =>
    "charges" in what
      ? Result.succeed({ charging: what, note: what._tag === "Invoiced" ? null : CorrectionId.make(id) })
      : Result.failVoid,
  );
  const parts = yield* Effect.forEach(
    Array.chunksOf(issued, together),
    Effect.fnUntraced(function* (part) {
      const invoices = yield* read.query.invoices.findMany({
        where: { id: { in: Array.dedupe(Array.map(part, ({ charging }) => charging.invoiceId)) } },
        with: { customer: { with: { money: true } } },
      });
      const corrections = yield* read.query.corrections.findMany({
        where: { id: { in: Array.filter(Array.map(part, Struct.get("note")), Predicate.isNotNull) } },
      });
      return yield* Effect.forEach(
        part,
        Effect.fnUntraced(function* ({ charging, note }) {
          const invoice = yield* Effect.orDie(among(invoices, charging.invoiceId));
          const correction = note === null ? null : yield* Effect.orDie(among(corrections, note));
          const document = { invoice, correction };
          return { bill: yield* billOf(document, charging), buyer: yield* buyerOf(document) };
        }),
      );
    }),
  );
  return Array.flatten(parts);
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

const concernOf = ({ invoice: { customerId }, invoiceId }: Found) =>
  ({ customerId, matters: [{ _tag: "Invoice", id: invoiceId }] }) as const;

/** Has a program get a document. */
const enter = Effect.fnUntraced(function* (found: Found) {
  const { bookkeeper, correction, id, invoice, invoiceId } = found;
  const { bill, buyer, knownBefore } = yield* inquiry(
    Effect.all({
      bill: Effect.flatMap(chargedBy(found), (charging) => billOf(found, charging)),
      buyer: buyerOf(found),
      knownBefore: knownAs(found),
    }),
  );
  const program = yield* Modules.chosen("bookkeeper", bookkeeper);
  const concern = concernOf(found);
  const customer = yield* program
    .customer(buyer, knownBefore)
    .pipe(Modules.logged(bookkeeper, "customer", bill.number, concern));
  // Whoever is known there now is not made once more if the document has to be tried again.
  yield* operation(change(id, { customer }));
  const file = yield* inquiry(
    correction === null ? Documents.invoicePdf(invoiceId) : Documents.correctionPdf(correction.id),
  );
  const taken = yield* program
    .enter({ ...bill, file: Struct.pick(file, ["name", "content"]) }, customer)
    .pipe(Modules.logged(bookkeeper, "enter", bill.number, concern));
  const label = yield* Modules.nameOf(bookkeeper);
  yield* operation(
    Effect.gen(function* () {
      const { now } = yield* Office;
      yield* change(id, {
        state: "entered",
        document: taken.id,
        // What comes from outside becomes a link only if it is one.
        address: Option.getOrNull(Schema.decodeUnknownOption(WebAddress)(taken.address)),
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

/** By what a program knows the document that a payment is of. Nothing as long as it does not have it. */
const documentKnown = Effect.fnUntraced(function* ({ bookkeeper, correctionId, invoiceId }: Found) {
  const { read } = yield* Database;
  const found = yield* read.query.submissions.findFirst({
    where: {
      bookkeeper,
      invoiceId,
      correctionId: correctionId ?? { isNull: true },
      transactionId: { isNull: true },
      state: "entered",
    },
    columns: { document: true },
  });
  return found?.document ?? null;
});

/** Has a program note what a document got of a payment. One that is told of no payments forgets that it was to be. */
const pay = Effect.fnUntraced(function* (
  found: Found,
  amount: Amount.Amount,
  { gateway, id: transactionId, paidOn, reference, struck }: NonNullable<Found["transaction"]>,
) {
  const { bookkeeper, id, invoice, invoiceId } = found;
  const program = yield* Modules.chosen("bookkeeper", bookkeeper);
  const document = yield* inquiry(documentKnown(found));
  if (program.pay === undefined || document === null) {
    yield* operation(Writer.use((writer) => writer.delete(submissions).where(eq(submissions.id, id))));
    return;
  }
  const of = documentOf(found);
  const currency = Struct.pick(invoice.customer.money, ["code", "decimals"]);
  yield* program
    .pay(
      {
        id: transactionId,
        document: of,
        paidOn,
        amount,
        currency,
        through: yield* Modules.nameOf(gateway),
        reference,
        strikes: struck,
      },
      document,
    )
    .pipe(Modules.logged(bookkeeper, "pay", of.number, concernOf(found)));
  const label = yield* Modules.nameOf(bookkeeper);
  yield* operation(
    Effect.gen(function* () {
      const { now } = yield* Office;
      yield* change(id, { state: "entered", settledAt: now });
      yield* audit(
        {
          _tag: "PaymentSubmitted",
          invoiceId,
          invoice: invoice.number ?? "",
          amount: { amount, currency },
          reference,
          program: label,
        },
        invoice.customerId,
      );
    }),
  );
});

/** Has a program get a document or a payment, unless it has it. */
export const submit = Effect.fn("Bookkeeping.submit")(function* (id: SubmissionId) {
  const found = yield* inquiry(find(id));
  const { amount, state, transaction } = found;
  if (state === "entered") return;
  yield* transaction === null || amount === null ? enter(found) : pay(found, amount, transaction);
});

/** Notes that a program did not get a document, which staff read of among the failed jobs. */
export const giveUp = Effect.fn("Bookkeeping.giveUp")(function* (id: SubmissionId) {
  const { now } = yield* Office;
  yield* change(id, { state: "failed", settledAt: now });
});

/** So many documents of a program are ordered at once. The others wait for their turn. */
const atOnce = 20;

/**
 * Orders the next documents and payments of each program that is in use. What is ordered already is not ordered again, and a
 * payment waits for its document.
 */
export const orderNext = operation(
  Effect.gen(function* () {
    const { read } = yield* Database;
    yield* Effect.forEach(
      yield* Modules.bookkeepersInUse,
      Effect.fnUntraced(function* ({ name }) {
        const next = yield* read
          .select({ id: submissions.id, invoiceId: submissions.invoiceId })
          .from(submissions)
          .where(
            and(
              eq(submissions.bookkeeper, name),
              eq(submissions.state, "waiting"),
              or(
                isNull(submissions.transactionId),
                exists(
                  read
                    .select({ id: entered.id })
                    .from(entered)
                    .where(
                      and(
                        eq(entered.bookkeeper, submissions.bookkeeper),
                        eq(entered.invoiceId, submissions.invoiceId),
                        sql`${entered.correctionId} is not distinct from ${submissions.correctionId}`,
                        isNull(entered.transactionId),
                        eq(entered.state, "entered"),
                      ),
                    ),
                ),
              ),
            ),
          )
          .orderBy(asc(submissions.id))
          .limit(atOnce);
        yield* Effect.forEach(next, ({ id, invoiceId }) => offer(id, invoiceId), { discard: true });
      }),
      { discard: true },
    );
  }),
).pipe(Effect.withSpan("Bookkeeping.orderNext"));

/** Has a program get the documents that it lacks since a day, or the payments of them, and answers how many documents these are. */
export const submitEarlier = Effect.fn("Bookkeeping.submitEarlier")(function* (
  name: BookkeeperName,
  { since }: EarlierDocuments,
) {
  const program = yield* Effect.fromOption(
    Array.findFirst(yield* Modules.bookkeepersInUse, (one) => one.name === name),
    () => new Refused({ rule: "module_unavailable" }),
  );
  const ordered = yield* Submissions.orderSince(program, since);
  const count = Array.dedupe(Array.map(ordered, ({ document }): string => document)).length;
  if (count > 0) {
    yield* Failures.settleFor(Array.map(ordered, Struct.get("id")));
    yield* audit({
      _tag: "EarlierDocumentsSubmitted",
      program: yield* Modules.nameOf(name),
      since,
      count,
    });
  }
  return count;
});

/** What a program has got, for those who may see invoices. */
export const submittedTo = Effect.fn("Bookkeeping.submittedTo")(function* (bookkeeper: BookkeeperName) {
  const { permissions } = yield* self;
  if (!grants(permissions, "billing")) return null;
  const { read } = yield* Database;
  const latest = yield* read.query.submissions.findMany({
    where: { bookkeeper, settledAt: { isNotNull: true } },
    with: {
      invoice: { columns: { number: true }, with: { customer: { ...ofName, with: { money: true } } } },
      correction: true,
    },
    orderBy: { settledAt: "desc", id: "desc" },
    limit: mostSubmitted,
  });
  return {
    ...(yield* Submissions.countsOf(submissions, eq(submissions.bookkeeper, bookkeeper))),
    latest: Array.flatMap(latest, ({ amount, correction, invoice, settledAt, ...one }) => {
      const { money, ...customer } = invoice.customer;
      const currency = Struct.pick(money, ["code", "decimals"]);
      return settledAt === null
        ? []
        : [
            {
              ...Struct.pick(one, ["invoiceId", "state", "address"]),
              ...documentOf({ correction, invoice }),
              payment: amount === null ? null : { amount, currency },
              customer,
              settledAt,
            },
          ];
    }),
  } satisfies SubmittedDocuments;
});
