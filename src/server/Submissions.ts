/**
 * Which documents the programs for accounting are to get, and which payments of these. Each program that is in use when a
 * document is issued is to get it, which is noted in the same transaction, and so is each payment of a document that a
 * program has or is to get. Earlier ones are noted when staff ask for them.
 */
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Schema, Stream, Struct } from "effect";

import { type CalendarDate, startOfMonth } from "#domain/CalendarDate";
import { CorrectionId, InvoiceId, SubmissionId, type TransactionId } from "#domain/Ids";
import type { SubmissionState } from "#domain/Submissions";

import { dayIn, documents } from "./Books.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";

const { allocations, customers, submissions, taxRecords, transactions } = tables;

/** What was noted, and about which document. */
const Noted = Schema.Array(Schema.Struct({ id: SubmissionId, document: Schema.Union([InvoiceId, CorrectionId]) }));
const decodeNoted = Schema.decodeUnknownEffect(Noted);

type Program = Effect.Success<typeof Modules.bookkeepersInUse>[number];

/** A column by its name alone, as it is written where rows are added. */
const column = ({ name }: { readonly name: string }) => sql.identifier(name);

/** What was noted already stays as it is, unless the program did not take it. */
const onceMore = sql`on conflict (${column(submissions.bookkeeper)}, ${column(submissions.invoiceId)},
    ${column(submissions.correctionId)}, ${column(submissions.transactionId)})
  do update set ${column(submissions.state)} = 'waiting', ${column(submissions.settledAt)} = null
  where ${submissions.state} = 'failed'
  returning ${submissions.id}, coalesce(${submissions.correctionId}, ${submissions.invoiceId}) as document`;

/**
 * Notes some documents for a program, and answers which. It gets each once, and once more only what it did not take.
 * What only sells credit charges nothing, as in the books, and what is in a currency that the program does not take
 * stays away from it.
 */
const note = Effect.fnUntraced(function* ({ currencies, name }: Program, which: SQL) {
  const { stream } = yield* Database;
  const noted = yield* Stream.runCollect(
    stream(sql`with ${documents(null)}
      insert into ${submissions} (${column(submissions.bookkeeper)}, ${column(submissions.invoiceId)}, ${column(submissions.correctionId)})
      select ${name}::text, documents.invoice_id, nullif(documents.id, documents.invoice_id)
      from documents join ${customers} on ${customers.id} = documents.customer_id
      where ${and(
        which,
        sql`(documents.total <> documents.funds or documents.untaxed <> 0)`,
        currencies === null ? undefined : inArray(customers.currency, [...currencies]),
      )}
      order by documents.day, documents.id
      ${onceMore}`),
  );
  return yield* Effect.orDie(decodeNoted(noted));
});

/**
 * What each document got of each payment. Money for an invoice is first for what the invoice charges, and then for its debit
 * notes in their order, as each of them is a debt of its own in other books. What went back with a credit note is of that.
 */
const shares = sql`${documents(null)},
  owed as (
    select documents.invoice_id, documents.id,
      sum(documents.total) over in_turn - documents.total as above,
      case when lead(documents.id) over in_turn is not null then sum(documents.total) over in_turn end as below
    from documents where documents.kind <> 'Credited'
    window in_turn as (partition by documents.invoice_id order by documents.id <> documents.invoice_id, documents.id)
  ),
  got as (
    select ${allocations.invoiceId} as invoice_id, ${allocations.transactionId} as transaction_id, ${allocations.amount} as amount,
      sum(${allocations.amount}) over (partition by ${allocations.invoiceId} order by ${allocations.transactionId}) as after
    from ${allocations} where ${allocations.correctionId} is null
  ),
  shares as (
    select got.invoice_id, nullif(owed.id, owed.invoice_id) as correction_id, got.transaction_id,
      sign(got.amount) * (
        least(greatest(got.after, got.after - got.amount), coalesce(owed.below, greatest(got.after, got.after - got.amount)))
        - greatest(least(got.after, got.after - got.amount), owed.above)
      ) as amount, sign(got.amount) as way
    from got join owed on owed.invoice_id = got.invoice_id
    union all
    select ${allocations.invoiceId}, ${allocations.correctionId}, ${allocations.transactionId}, ${allocations.amount},
      sign(${allocations.amount})
    from ${allocations} where ${allocations.correctionId} is not null
  )`;

/** Notes some payments for programs that have the documents of them or are to get these, and answers which. */
const notePayments = Effect.fnUntraced(function* (programs: ReadonlyArray<Program>, which: SQL) {
  if (!Array.isReadonlyArrayNonEmpty(programs)) return [];
  const { stream } = yield* Database;
  const noted = yield* Stream.runCollect(
    stream(sql`with ${shares}
      insert into ${submissions} (${column(submissions.bookkeeper)}, ${column(submissions.invoiceId)}, ${column(submissions.correctionId)},
        ${column(submissions.transactionId)}, ${column(submissions.amount)})
      select known.bookkeeper, shares.invoice_id, shares.correction_id, shares.transaction_id, shares.amount
      from shares
      join ${submissions} as known on known.invoice_id = shares.invoice_id and known.transaction_id is null
        and known.correction_id is not distinct from shares.correction_id
      join ${transactions} on ${transactions.id} = shares.transaction_id
      where ${and(
        which,
        // What an invoice and its debit notes have no part in is none of theirs.
        sql`shares.amount * shares.way > 0`,
        sql`known.bookkeeper in ${Array.map(programs, Struct.get("name"))}`,
        sql`not ${transactions.isPast}`,
      )}
      order by ${transactions.paidOn}, ${transactions.id}
      ${onceMore}`),
  );
  return yield* Effect.orDie(decodeNoted(noted));
});

/**
 * How many documents wait for their turn at some other system, how many it did not take, and how many it has got since the
 * month began.
 */
export const countsOf = Effect.fnUntraced(function* (noted: typeof submissions | typeof taxRecords, isIts: SQL) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const settledOn = dayIn(noted.settledAt, DateTime.zoneToString(settings.timeZone));
  const of = (state: SubmissionState) => and(isIts, eq(noted.state, state));
  return {
    waiting: yield* read.$count(noted, of("waiting")),
    failed: yield* read.$count(noted, of("failed")),
    entered: yield* read.$count(noted, and(of("entered"), sql`${settledOn} >= ${startOfMonth(today)}::date`)),
  };
});

/**
 * Has every program that is in use get a document, in the transaction that issues it. What was paid of a pro forma invoice
 * before it became this one goes there as well.
 */
export const order = Effect.fn("Submissions.order")(function* (
  invoiceId: InvoiceId,
  correctionId: CorrectionId | null,
) {
  const programs = yield* Modules.bookkeepersInUse;
  yield* Effect.forEach(programs, (program) => note(program, sql`documents.id = ${correctionId ?? invoiceId}`), {
    discard: true,
  });
  if (correctionId === null) yield* notePayments(programs, sql`shares.invoice_id = ${invoiceId}`);
});

/** Has every program get what a payment is for an invoice, in the transaction that books it. */
export const orderPayment = Effect.fn("Submissions.orderPayment")(function* (
  invoiceId: InvoiceId,
  transactionId: TransactionId,
) {
  yield* notePayments(
    yield* Modules.bookkeepersInUse,
    sql`shares.invoice_id = ${invoiceId} and shares.transaction_id = ${transactionId}`,
  );
});

/** Has a program get what it lacks of the documents that were issued since a day, and of the money that moved since then. */
export const orderSince = Effect.fn("Submissions.orderSince")(function* (program: Program, since: CalendarDate) {
  const noted = yield* note(program, sql`documents.day >= ${since}::date`);
  const paid = yield* notePayments([program], sql`${transactions.paidOn} >= ${since}::date`);
  return [...noted, ...paid];
});
