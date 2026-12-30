/**
 * Which documents the programs for accounting are to get. Each program that is in use when a document is issued is to get
 * it, which is noted in the same transaction. Earlier ones are noted when staff ask for them.
 */
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Schema, Stream } from "effect";

import { type CalendarDate, startOfMonth } from "#domain/CalendarDate";
import { type CorrectionId, type InvoiceId, SubmissionId } from "#domain/Ids";
import type { SubmissionState } from "#domain/Submissions";

import { dayIn, documents } from "./Books.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";

const { customers, submissions, taxRecords } = tables;

const decodeNoted = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ id: SubmissionId })));

type Program = Effect.Success<typeof Modules.bookkeepersInUse>[number];

/** A column by its name alone, as it is written where rows are added. */
const column = ({ name }: { readonly name: string }) => sql.identifier(name);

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
      on conflict (${column(submissions.bookkeeper)}, ${column(submissions.invoiceId)}, ${column(submissions.correctionId)})
      do update set ${column(submissions.state)} = 'waiting', ${column(submissions.settledAt)} = null
      where ${submissions.state} = 'failed'
      returning ${submissions.id}`),
  );
  return Array.map(yield* Effect.orDie(decodeNoted(noted)), ({ id }) => id);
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

/** Has every program that is in use get a document, in the transaction that issues it. */
export const order = Effect.fn("Submissions.order")(function* (
  invoiceId: InvoiceId,
  correctionId: CorrectionId | null,
) {
  yield* Effect.forEach(
    yield* Modules.bookkeepersInUse,
    (program) => note(program, sql`documents.id = ${correctionId ?? invoiceId}`),
    { discard: true },
  );
});

/** Has a program get what it lacks of the documents that were issued since a day. */
export const orderSince = Effect.fn("Submissions.orderSince")((program: Program, since: CalendarDate) =>
  note(program, sql`documents.day >= ${since}::date`),
);
