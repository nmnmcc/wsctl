/**
 * Of which documents a service for sales taxes is told, for the returns that the operator files from there: of an invoice
 * once it is paid, and of what corrects it from then on. Each is noted in the transaction in which that happens. What nobody
 * pays is told to nobody.
 */
import { Array, Effect, Option, Result, Struct } from "effect";

import type { CalendarDate } from "#domain/CalendarDate";
import type { CorrectionId, InvoiceId, TaxRecordId } from "#domain/Ids";
import type { ModuleName } from "#domain/Modules";
import * as Tax from "#domain/Tax";

import { Database, Writer } from "./database/Database.ts";
import { taxRecords } from "./database/schema/index.ts";
import { recordTax } from "./Jobs.ts";
import * as Modules from "./Modules.ts";
import { first, known, Office } from "./Operation.ts";

/** An invoice with everything that corrects it, and what a service was told of these. */
export const papersOf = (id: InvoiceId) =>
  Database.use(({ read }) =>
    known(
      read.query.invoices.findFirst({
        where: { id },
        with: {
          customer: { with: { money: true } },
          items: true,
          corrections: { with: { credited: { with: { item: true } } }, orderBy: { id: "asc" } },
          taxRecords: true,
        },
      }),
    ),
  );
export type Papers = Effect.Success<ReturnType<typeof papersOf>>;
type Correction = Papers["corrections"][number];
type Item = Papers["items"][number];

/** What an invoice sells, or what a debit note adds to it. */
export const addedBy = ({ items }: Papers, correctionId: CorrectionId | null): ReadonlyArray<Item> =>
  Array.filter(items, (item) => item.correctionId === correctionId);

/** What a credit note gives back, of whichever document it was. */
export const givenBackBy = ({ credited }: Correction): ReadonlyArray<Item> =>
  Array.map(credited, ({ amount, item }) => Tax.partOf(item, amount));

/** Whether a service is told of a line. Credit is no sale, but what it pays for later is. */
export const isSale = ({ amount, kind }: Item): boolean => kind !== "funds" && amount !== 0;

/** Notes what a service has not been told of an invoice yet. */
const note = Effect.fnUntraced(function* (papers: Papers, service: ModuleName, countsOn: CalendarDate) {
  const writer = yield* Writer;
  const invoiceId = papers.id;
  const add = Effect.fnUntraced(function* (correctionId: CorrectionId | null, ofId: TaxRecordId | null) {
    const { id } = yield* known(
      first(
        writer
          .insert(taxRecords)
          .values({ service, invoiceId, correctionId, ofId, countsOn })
          .returning({ id: taxRecords.id }),
      ),
    );
    yield* recordTax(id, invoiceId);
    return id;
  });
  const recordOf = (correctionId: CorrectionId | null) =>
    Array.findFirst(papers.taxRecords, (one) => one.correctionId === correctionId && one.ofId === null);
  const [additions, credits] = Array.partition(papers.corrections, (correction) =>
    correction.kind === "debit_note" ? Result.succeed(correction.id) : Result.fail(correction),
  );
  const sales = yield* Effect.forEach(
    Array.filter([null, ...additions], (id) => Array.some(addedBy(papers, id), isSale)),
    (correctionId) =>
      Effect.map(
        Option.match(recordOf(correctionId), {
          onNone: () => add(correctionId, null),
          onSome: ({ id }) => Effect.succeed(id),
        }),
        (id) => ({ correctionId, id }),
      ),
  );
  for (const credit of credits) {
    const from = Array.map(Array.filter(givenBackBy(credit), isSale), Struct.get("correctionId"));
    for (const { correctionId, id } of sales) {
      const isTold = Array.some(papers.taxRecords, (one) => one.correctionId === credit.id && one.ofId === id);
      if (!isTold && Array.contains(from, correctionId)) yield* add(credit.id, id);
    }
  }
});

/** Has a service told of an invoice that is paid, with what has corrected it before. */
export const paid = Effect.fn("TaxRecords.paid")(function* (id: InvoiceId) {
  const papers = yield* papersOf(id);
  const { paidOn, taxes } = papers;
  if (taxes.place === null || paidOn === null) return;
  const before = Array.head(papers.taxRecords);
  if (Option.isSome(before)) {
    const { today } = yield* Office;
    yield* note(papers, before.value.service, today);
    return;
  }
  const service = yield* Modules.taxServiceFor(taxes.place.address.country);
  if (Option.isSome(service)) yield* note(papers, service.value, paidOn);
});

/** Has the service that knows of an invoice told of what a credit note has just taken back. */
export const corrected = Effect.fn("TaxRecords.corrected")(function* (id: InvoiceId) {
  const papers = yield* papersOf(id);
  const { today } = yield* Office;
  const before = Array.head(papers.taxRecords);
  if (Option.isSome(before)) yield* note(papers, before.value.service, today);
});
