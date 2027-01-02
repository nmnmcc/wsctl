/**
 * The documents of some days as files in the formats of plugins, for programs for accounting that let no other program in.
 * Staff load them there by hand. Documents that a program cannot have are named with the reason, and never written nearly
 * right.
 */
import { Array, Effect, Result, Stream } from "effect";

import * as Amount from "#domain/Amount";
import { type BooksExport, type BooksFilter, mostOmissions, type Omission } from "#domain/Books";
import { NotFound } from "#domain/Errors";
import type { ModuleName } from "#domain/Modules";
import { type Span, spanOf } from "#domain/Spans";

import { billsIn } from "./Bookkeeping.ts";
import { plain } from "./Csv.ts";
import { archive } from "./documents/InvoiceFiles.ts";
import { bookedIn } from "./Journal.ts";
import * as Modules from "./Modules.ts";
import { hindranceOf } from "./modules/Bookkeeper.ts";
import type { Exporter, Written } from "./modules/Exporter.ts";
import { Office } from "./Operation.ts";

/** The rows of a document. */
type Rows = Array.NonEmptyReadonlyArray<ReadonlyArray<string>>;

const bookedAs = { invoice: "Invoiced", credit_note: "Credited", debit_note: "Debited" } as const;

const omissionOf = ({ currency, issuedOn, kind, number, total }: Written, reason: Omission["reason"]): Omission => ({
  day: issuedOn,
  kind: bookedAs[kind],
  document: number,
  amount: { amount: kind === "credit_note" ? Amount.negate(total) : total, currency },
  reason,
});

/** What a format makes of the documents of some days: the rows of each, and what it lacks. */
const readBy = ({ rows }: Exporter, documents: Effect.Success<ReturnType<typeof billsIn>>) =>
  Array.partition(documents, ({ bill, buyer }): Result.Result<Rows, Omission> => {
    const hindrance = hindranceOf(bill);
    return hindrance === null
      ? Result.mapError(rows(bill, buyer), (reason) => omissionOf(bill, reason))
      : Result.fail(omissionOf(bill, hindrance));
  });

const documentsIn = Effect.fnUntraced(function* ({ part, ...filter }: BooksFilter) {
  const { today } = yield* Office;
  const span = spanOf(filter, today);
  return { span, documents: yield* billsIn(yield* bookedIn({ ...span, part })) };
});

/** What the files of some days have and lack in each format that is in use. */
export const view = Effect.fn("BookFiles.view")(function* (filter: BooksFilter) {
  const formats = yield* Modules.exportersInUse;
  if (Array.isReadonlyArrayEmpty(formats)) return [];
  const { documents } = yield* documentsIn(filter);
  return yield* Effect.forEach(
    formats,
    Effect.fnUntraced(function* ({ label, name }) {
      const [written, omitted] = readBy(yield* Modules.chosen("exporter", name), documents);
      return {
        program: name,
        label,
        documents: written.length,
        omitted: Array.take(omitted, mostOmissions),
        omissions: omitted.length,
      } satisfies BooksExport;
    }),
  );
});

/** Puts as many documents into each file as the program takes at once. The rows of a document stay together. */
export const packed = (
  documents: ReadonlyArray<Rows>,
  { most }: Pick<Exporter, "most">,
): ReadonlyArray<Array.NonEmptyReadonlyArray<Rows>> =>
  Array.reduce(documents, Array.empty<Array.NonEmptyReadonlyArray<Rows>>(), (files, one) => {
    const last = files.at(-1);
    return last === undefined ||
      last.length === most.documents ||
      (most.rows !== null && Array.flatten(last).length + one.length > most.rows)
      ? [...files, [one]]
      : [...files.slice(0, -1), [...last, one]];
  });

const nameOf = (program: ModuleName, { from, until }: Span) => `${program}-${from}-${until}`;

/** The documents of some days in a format: a CSV file, or several in an archive if the program takes no more at once. */
export const file = Effect.fn("BookFiles.file")(function* (program: ModuleName, filter: BooksFilter) {
  if (!(yield* Modules.isInUse("exporter", program))) return yield* new NotFound();
  const exporter = yield* Modules.chosen("exporter", program);
  const { documents, span } = yield* documentsIn(filter);
  const [written] = readBy(exporter, documents);
  const name = nameOf(program, span);
  const type = "text/csv; charset=utf-8";
  const files = yield* Effect.forEach(packed(written, exporter), (some) =>
    plain([exporter.columns, ...Array.flatten(some)]),
  );
  return files.length > 1
    ? {
        name: `${name}.zip`,
        type: "application/zip",
        content: archive(
          Stream.fromIterable(
            Array.map(files, (content, index) => ({ name: `${name}-${index + 1}.csv`, type, content })),
          ),
        ),
      }
    : { name: `${name}.csv`, type, content: Stream.make(files[0] ?? (yield* plain([exporter.columns]))) };
});
