/**
 * Tells a service for sales taxes of the documents that are noted for it, with the tax that was charged for each kind of
 * product. What it refuses, or could not be told for hours, is given up, which tells the staff, who have it done again.
 */
import { eq } from "drizzle-orm";
import { Array, Effect, Option, pipe, Record, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { CorrectionId, InvoiceId, TaxRecordId } from "#domain/Ids";
import type { ModuleName } from "#domain/Modules";
import { grants } from "#domain/Permission";
import { mostSubmitted, type SubmittedDocuments, type TaxRecordView } from "#domain/Submissions";
import * as Tax from "#domain/Tax";

import * as Assessing from "./Assessing.ts";
import { policyOf } from "./Corrections.ts";
import { Database, Writer } from "./database/Database.ts";
import { taxRecords } from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import type { Sale, Sold } from "./modules/TaxService.ts";
import { asked, audit, inquiry, known, Office, operation } from "./Operation.ts";
import { ofName } from "./Reference.ts";
import { self } from "./Staff.ts";
import * as Submissions from "./Submissions.ts";
import { addedBy, givenBackBy, isSale, type Papers, papersOf } from "./TaxRecords.ts";

const change = (id: TaxRecordId, what: Partial<typeof taxRecords.$inferInsert>) =>
  Writer.use((writer) => writer.update(taxRecords).set(what).where(eq(taxRecords.id, id)));

/** A record among the papers of its invoice, with the one of the document of which it gives something back. */
const among = (papers: Papers, record: Papers["taxRecords"][number]) => ({
  record,
  papers,
  of: Array.findFirst(papers.taxRecords, (one) => one.id === record.ofId),
});
type Found = ReturnType<typeof among>;

const find = Effect.fnUntraced(function* (id: TaxRecordId) {
  const { read } = yield* Database;
  const record = yield* asked(read.query.taxRecords.findFirst({ where: { id } }));
  return among(yield* papersOf(record.invoiceId), record);
});

/** The invoice, or the note that corrects it. */
const documentOf = (papers: Papers, correctionId: CorrectionId | null) =>
  Option.getOrElse(
    Array.findFirst(papers.corrections, ({ id }) => id === correctionId),
    () => ({ ...Struct.pick(papers, ["assessed", "charges", "issuedOn", "number"]), kind: "invoice" as const }),
  );

/** By what a service knows a document. What gives something of a debit note back names it, as one credit note can do both. */
const numberIn = ({ of, papers, record }: Found): string => {
  const { number } = documentOf(papers, record.correctionId);
  const original = documentOf(papers, Option.match(of, { onNone: () => null, onSome: Struct.get("correctionId") }));
  return original.kind === "invoice" ? (number ?? "") : `${number ?? ""}/${original.number}`;
};

/** What kind of document it is, and by what the service knows it. */
const nameOf = (found: Found) => ({
  kind: documentOf(found.papers, found.record.correctionId).kind,
  number: numberIn(found),
});

/** The number of the document that a service is told of, by which staff know it. */
export const numberOf = (id: TaxRecordId) => Effect.map(find(id), numberIn);

const issueDayOf = ({ issuedOn }: ReturnType<typeof documentOf>) => known(Effect.succeed(issuedOn ?? undefined));

/** What is sold or given back of each tax class, without the taxes, and what falls on it of those that were charged. */
const soldBy = Effect.fnUntraced(function* ({ of, papers, record: { correctionId } }: Found) {
  const codeOf = yield* Assessing.codes;
  const document = documentOf(papers, correctionId);
  const lines =
    "credited" in document && document.kind === "credit_note" ? givenBackBy(document) : addedBy(papers, correctionId);
  return pipe(
    Array.zipWith(lines, Tax.chargedByLine(policyOf(papers), lines, document), (item, tax) => ({ ...item, tax })),
    Array.filter(
      (item) =>
        isSale(item) &&
        Option.match(of, {
          onNone: () => true,
          onSome: (original) => item.correctionId === original.correctionId,
        }),
    ),
    Array.groupBy((item) => Assessing.kindOf(item)),
    Record.toEntries,
    Array.map(([kind, same]): Sold => {
      const amount = Amount.sumAll(Array.map(same, Struct.get("amount")));
      const tax = Amount.sumAll(Array.map(same, Struct.get("tax")));
      return {
        kind,
        code: codeOf(same[0]),
        amount: papers.taxInclusive ? Amount.subtract(amount, tax) : amount,
        tax,
      };
    }),
    Array.filter(({ amount }) => amount !== 0),
  );
});

/**
 * By what a service knows what it has computed for a document, if that is what it is told of. Credit that somebody bought
 * is no sale, and what is taken off one kind alone it was never asked about.
 */
const assessedFor = ({ papers, record: { correctionId, service } }: Found, sold: ReadonlyArray<Sold>) => {
  const document = documentOf(papers, correctionId);
  const isWhole =
    Array.every(addedBy(papers, correctionId), ({ kind }) => kind !== "funds") &&
    Array.every(sold, ({ amount }) => amount > 0);
  return document.kind !== "credit_note" && isWhole && document.assessed?.service === service
    ? document.assessed.reference
    : null;
};

const saleOf = Effect.fnUntraced(function* (found: Found) {
  const { papers, record } = found;
  const sold = yield* soldBy(found);
  const { settings } = yield* Office;
  const { address, isExempt } = yield* known(Effect.succeed(papers.taxes.place ?? undefined));
  return {
    number: numberIn(found),
    from: settings.companyAddress ?? address,
    to: address,
    on: yield* issueDayOf(documentOf(papers, record.correctionId)),
    countsOn: record.countsOn,
    currency: Struct.pick(papers.customer.money, ["code", "decimals"]),
    customer: papers.customerId,
    isExempt,
    sold,
    assessed: assessedFor(found, sold),
  } satisfies Sale;
});

/** Tells a service of a document, unless it knows of it. */
const tell = Effect.fnUntraced(function* (id: TaxRecordId) {
  const found = yield* inquiry(find(id));
  const { of, papers, record } = found;
  if (record.state === "entered") return;
  const sale = yield* inquiry(saleOf(found));
  const { returned, sold } = yield* Modules.chosen("taxService", record.service);
  const { reference, tax } = yield* Option.match(of, {
    onNone: () => sold(sale),
    onSome: (original) =>
      Effect.gen(function* () {
        const document = documentOf(papers, original.correctionId);
        return yield* returned(sale, {
          number: document.number ?? "",
          on: yield* issueDayOf(document),
          reference: original.reference ?? "",
        });
      }),
  }).pipe(
    Modules.logged(record.service, Option.isNone(of) ? "sold" : "returned", sale.number, {
      customerId: papers.customerId,
      matters: [{ _tag: "Invoice", id: papers.id }],
    }),
  );
  const program = yield* Modules.nameOf(record.service);
  const document = documentOf(papers, record.correctionId);
  yield* operation(
    Effect.gen(function* () {
      const { now } = yield* Office;
      yield* change(id, { state: "entered", reference, tax, settledAt: now });
      yield* audit(
        {
          _tag: "DocumentSubmitted",
          invoiceId: papers.id,
          invoice: papers.number ?? "",
          correction: document.kind === "invoice" ? null : Struct.pick(document, ["kind", "number"]),
          program,
        },
        papers.customerId,
      );
    }),
  );
});

/** Has a service know of a document, and before that of the one of which it gives something back. */
export const record = Effect.fn("TaxReporting.record")(function* (id: TaxRecordId) {
  const { of } = yield* inquiry(find(id));
  if (Option.isSome(of)) yield* tell(of.value.id);
  yield* tell(id);
});

/** Notes that a service was not told of a document, which staff read of among the failed jobs. */
export const giveUp = Effect.fn("TaxReporting.giveUp")(function* (id: TaxRecordId) {
  const { now } = yield* Office;
  yield* change(id, { state: "failed", settledAt: now });
});

/** What a service is told of an invoice and of what corrects it, for staff. */
export const recordsOf = Effect.fn("TaxReporting.recordsOf")(function* (id: InvoiceId) {
  const papers = yield* papersOf(id);
  return yield* Effect.forEach(papers.taxRecords, (noted) => {
    const found = among(papers, noted);
    return Effect.map(soldBy(found), (sold): TaxRecordView => ({
      ...Struct.pick(noted, ["id", "service", "state", "countsOn", "tax"]),
      ...nameOf(found),
      charged: Amount.sumAll(Array.map(sold, Struct.get("tax"))),
    }));
  });
});

/** What a service has got, for those who may see invoices. */
export const submittedTo = Effect.fn("TaxReporting.submittedTo")(function* (service: ModuleName) {
  const { permissions } = yield* self;
  if (!grants(permissions, "billing")) return null;
  const { read } = yield* Database;
  const latest = yield* read.query.taxRecords.findMany({
    where: { service, settledAt: { isNotNull: true } },
    with: { invoice: { columns: {}, with: { customer: ofName } } },
    orderBy: { settledAt: "desc", id: "desc" },
    limit: mostSubmitted,
  });
  return {
    ...(yield* Submissions.countsOf(taxRecords, eq(taxRecords.service, service))),
    latest: yield* Effect.forEach(
      Array.flatMap(latest, ({ settledAt, ...one }) => (settledAt === null ? [] : [{ ...one, settledAt }])),
      ({ id, invoice, invoiceId, settledAt, state }) =>
        Effect.map(find(id), (found) => ({
          ...nameOf(found),
          invoiceId,
          state,
          settledAt,
          customer: invoice.customer,
          address: null,
          payment: null,
        })),
    ),
  } satisfies SubmittedDocuments;
});
