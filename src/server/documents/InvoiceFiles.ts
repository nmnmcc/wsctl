/**
 * Many invoices, and what corrects them, as one file for whoever files them, prints them or passes them on. An archive is
 * made while it is sent, document by document, so it takes no more memory for a year than for a day.
 */
import { Array, Effect, HashMap, Match, Number, Option, Order, pipe, Schema, Stream, String } from "effect";
import { Zip } from "effect/encoding";

import { CalendarDate } from "#domain/CalendarDate";
import { type InvoiceFormat, type InvoicesFigures, type InvoicesInFile, mostInFile } from "#domain/Documents";
import { NotFound } from "#domain/Errors";
import { CorrectionId, InvoiceId } from "#domain/Ids";
import { companyCountry } from "#domain/Settings";

import { Database } from "../database/Database.ts";
import { given } from "../database/Search.ts";
import * as Exports from "../Exports.ts";
import type { Condition } from "../LateServices.ts";
import { refuse } from "../Ledger.ts";
import type { Enclosure } from "../mail/Enclosures.ts";
import { inquiry, Office } from "../Operation.ts";
import { type Reads, wordingFor } from "../Wording.ts";
import { correctionSheet, electronicOf, fileName, invoiceSheet, printed, publish } from "./Documents.ts";

const named = { number: Schema.String, issuedOn: CalendarDate };

/** What is issued as a document of its own. */
const Listed = Schema.TaggedUnion({
  Invoice: { ...named, id: InvoiceId },
  Correction: { ...named, id: CorrectionId },
});
type Listed = typeof Listed.Type;

/** So many documents a file can have at most, whatever its form is. */
const most = Number.max(mostInFile.pdf, mostInFile.pdfs);

/** For whom a file is made. What a national system for invoices is still to take is for nobody but staff. */
type Reader = "others" | "staff";

/** The documents that are wanted, by their days. There is one more than any file can have if there are too many. */
const listed = Effect.fnUntraced(function* (
  { corrections, customerId, from, gateway, invoices, status, until }: InvoicesInFile,
  reader: Reader,
  isElectronic?: true,
) {
  const { read } = yield* Database;
  const meant: Condition = {
    id: given(invoices === undefined ? undefined : { in: [...invoices] }),
    customerId: given(customerId),
    number: { isNotNull: true as const },
    status: given(status),
    // A pro forma invoice is issued again once it is paid, and would be there twice.
    isFinal: given(invoices === undefined ? true : undefined),
    ...(gateway === undefined ? {} : { OR: [{ gateway }, { allocations: { transaction: { gateway } } }] }),
  };
  const found = yield* read.query.invoices.findMany({
    columns: { id: true, number: true, issuedOn: true },
    where: {
      AND: [meant],
      issuedOn: { gte: given(from), lte: given(until) },
      electronic: given(isElectronic && { isNotNull: true as const }),
      ...(reader === "staff" ? {} : { NOT: { clearances: { correctionId: { isNull: true }, isHeld: true } } }),
    },
    orderBy: { issuedOn: "asc", id: "asc" },
    limit: most + 1,
  });
  const changes =
    corrections === undefined
      ? []
      : yield* read.query.corrections.findMany({
          columns: { id: true, number: true, issuedOn: true },
          where: {
            invoice: { AND: [meant] },
            issuedOn: { gte: given(from), lte: given(until) },
            electronic: given(isElectronic && { isNotNull: true as const }),
            ...(reader === "staff" ? {} : { NOT: { clearances: { isHeld: true } } }),
          },
          orderBy: { issuedOn: "asc", id: "asc" },
          limit: most + 1,
        });
  return pipe(
    [
      ...Array.map(found, ({ number, ...invoice }) =>
        Listed.make({ _tag: "Invoice", ...invoice, number: number ?? "" }),
      ),
      ...Array.map(changes, (correction) => Listed.make({ _tag: "Correction", ...correction })),
    ],
    Array.sortWith(({ issuedOn }) => issuedOn, Order.String),
    Array.take(most + 1),
  );
});

/** An invoice, or a note of one. */
type Document =
  | { readonly _tag: "Invoice"; readonly id: InvoiceId }
  | { readonly _tag: "Correction"; readonly id: CorrectionId };

const issuedAs = Effect.fnUntraced(function* (one: Document) {
  return one._tag === "Invoice" ? yield* invoiceSheet(one.id) : yield* correctionSheet(one.id);
});

/** The PDF of a document. It is read by itself, so that the database has no transaction open for as long as somebody loads the file. */
export const pdfOf = (one: Document) =>
  inquiry(Effect.flatMap(issuedAs(one), ({ electronic, sheet }) => publish(electronic, sheet)));

/** A document alone, in the form in which its archive has it. In one of e-invoices it is only if it has one. */
const alone = (format: "electronic" | "pdfs") =>
  Effect.fnUntraced(function* (one: Listed) {
    const document = yield* issuedAs(one);
    return format === "pdfs"
      ? Option.some(yield* publish(document.electronic, document.sheet))
      : yield* electronicOf(document);
  });

/** How often each name was asked for, in small letters. */
type Taken = HashMap.HashMap<string, number>;

/** A name that no other file has, also where small letters are the same as large ones: the one that is meant, or it with a number. */
const distinctName = (taken: Taken, meant: string): readonly [Taken, string] => {
  const key = String.toLowerCase(meant);
  const numbered = (times: number) => (times === 1 ? meant : String.replace(/(?=\.[a-z]+$)/, `-${times}`)(meant));
  const free = (times: number): number =>
    times > 1 && HashMap.has(taken, String.toLowerCase(numbered(times))) ? free(times + 1) : times;
  const times = free(Option.getOrElse(HashMap.get(taken, key), () => 0) + 1);
  const name = numbered(times);
  return [HashMap.set(HashMap.set(taken, String.toLowerCase(name), 1), key, times), name];
};

export const distinctNames = (names: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.mapAccum(names, HashMap.empty<string, number>(), distinctName)[1];

/** Gives each file a name of its own. The operator chooses how they are named. */
const distinct = <E, R>(files: Stream.Stream<Enclosure, E, R>) =>
  Stream.mapAccum(
    files,
    () => HashMap.empty<string, number>(),
    (taken, file) => {
      const [known, name] = distinctName(taken, file.name);
      return [known, [{ ...file, name }]];
    },
  );

/** An archive of files. What is compressed already is not compressed again. */
export const archive = <E, R>(files: Stream.Stream<Enclosure, E, R>) =>
  distinct(files).pipe(
    Stream.map(({ content, name, type }) =>
      Zip.file(name, content, { method: type === "application/pdf" ? "Store" : "Deflate" }),
    ),
    Stream.pipeThroughChannel(Zip.encode()),
    Stream.orDie,
  );

const archived = (format: "electronic" | "pdfs", documents: ReadonlyArray<Listed>) =>
  Stream.fromIterable(documents).pipe(
    // Each is read by itself, so that the database has no transaction open for as long as somebody loads the file.
    Stream.mapEffect((one) => inquiry(alone(format)(one))),
    Stream.map(Option.toArray),
    Stream.flattenIterable,
    archive,
  );

const table = (documents: ReadonlyArray<Listed>, reads: Omit<Reads, "region">) =>
  Exports.ofDocuments(
    {
      invoices: Array.map(Array.filter(documents, Listed.guards.Invoice), ({ id }) => id),
      corrections: Array.map(Array.filter(documents, Listed.guards.Correction), ({ id }) => id),
    },
    reads,
  );

const onePdf = Effect.fnUntraced(function* (name: string, documents: Array.NonEmptyReadonlyArray<Listed>) {
  const sheets = yield* Effect.forEach(documents, (one) => Effect.map(issuedAs(one), ({ sheet }) => sheet));
  // Factur-X is one invoice in one file.
  return yield* printed(name, sheets, null);
});

/** How many documents a file would have. */
export const count = Effect.fn("InvoiceFiles.count")(function* (wanted: InvoicesInFile, reader: Reader) {
  return (yield* listed(wanted, reader)).length;
});

/** The invoices that are wanted as one file, for a reader of some language. */
export const file = Effect.fn("InvoiceFiles.file")(function* (
  wanted: InvoicesInFile,
  reader: Reader,
  reads: Omit<Reads, "region">,
) {
  const { format = "pdf" } = wanted;
  const { settings } = yield* Office;
  const documents = yield* listed(wanted, reader, format === "electronic" ? true : undefined);
  if (documents.length > mostInFile[format]) return yield* refuse("documents_too_many");
  if (!Array.isReadonlyArrayNonEmpty(documents)) {
    return yield* (yield* count(wanted, "staff")) > 0 && reader === "others" ? refuse("document_held") : new NotFound();
  }
  const { format: words, messages } = yield* wordingFor({ ...reads, region: companyCountry(settings) }, settings);
  const called = messages.document.invoices(words.count(documents.length));
  const name = `${called}-${documents[0].number}-${Array.lastNonEmpty(documents).number}`;
  const zip = Effect.fnUntraced(function* (kind: "electronic" | "pdfs") {
    const files = archived(kind, documents);
    // It is read after the request is answered.
    const context = yield* Effect.context<Stream.Services<typeof files>>();
    return { name: `${fileName(name)}.zip`, type: "application/zip", content: Stream.provideContext(files, context) };
  });
  return yield* Match.value(format).pipe(
    Match.when("pdf", () =>
      Effect.map(onePdf(name, documents), (pdf) => ({ ...pdf, content: Stream.succeed(pdf.content) })),
    ),
    Match.when("csv", () =>
      Effect.map(table(documents, reads), (rows) => ({ ...rows, name: `${fileName(name)}.csv` })),
    ),
    Match.orElse(zip),
  );
});

/** So many documents tell how large all of them are. */
const tried = 3;

/** Some of them from the first to the last. */
const sampleOf = (documents: ReadonlyArray<Listed>): ReadonlyArray<Listed> =>
  documents.length <= tried
    ? documents
    : Array.getSomes(
        Array.makeBy(tried, (place) =>
          Array.get(documents, Math.floor((place * (documents.length - 1)) / (tried - 1))),
        ),
      );

const sizeOf = <E, R>(content: Stream.Stream<Uint8Array, E, R>) =>
  Stream.runFold(
    content,
    () => 0,
    (sum, part) => sum + part.length,
  );

/** What some documents take, reckoned up to all of them. What the file has only once is not multiplied. */
const upTo = (all: number, some: { readonly count: number; readonly bytes: number }, once: number): number =>
  some.count === 0 ? 0 : Math.round(once + ((some.bytes - once) * all) / some.count);

/** How many documents a file would have, and about how large it would be. */
export const figures = Effect.fn("InvoiceFiles.figures")(function* (wanted: InvoicesInFile) {
  const { settings } = yield* Office;
  const documents = yield* listed(wanted, "staff");
  const electronic = yield* listed(wanted, "staff", true);
  const [some, few] = [sampleOf(documents), sampleOf(electronic)];
  const reads = { language: settings.language, timeZone: null };
  const [first] = some;
  if (!Array.isReadonlyArrayNonEmpty(some) || first === undefined) {
    return { documents: 0, electronic: 0, bytes: { pdf: 0, pdfs: 0, electronic: 0, csv: 0 } } satisfies InvoicesFigures;
  }
  const rows = (of: ReadonlyArray<Listed>) => Effect.flatMap(table(of, reads), ({ content }) => sizeOf(content));
  const one = (yield* onePdf("", [first])).content.length;
  const together = some.length === 1 ? one : (yield* onePdf("", some)).content.length;
  // The fonts and the logo are in a PDF once, however many pages it has.
  const once = some.length === 1 ? one : one - (together - one) / (some.length - 1);
  const measured: Readonly<Record<InvoiceFormat, number>> = {
    pdf: upTo(documents.length, { count: some.length, bytes: together }, once),
    pdfs: upTo(documents.length, { count: some.length, bytes: yield* sizeOf(archived("pdfs", some)) }, 0),
    electronic: upTo(electronic.length, { count: few.length, bytes: yield* sizeOf(archived("electronic", few)) }, 0),
    csv: upTo(documents.length, { count: some.length, bytes: yield* rows(some) }, yield* rows([])),
  };
  return { documents: documents.length, electronic: electronic.length, bytes: measured } satisfies InvoicesFigures;
});
