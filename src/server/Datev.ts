/**
 * The books as files for DATEV, in the formats that it describes: the postings as a batch (Buchungsstapel), the customers
 * as its debtors, and the documents themselves for the archive of Unternehmen online, which the postings name.
 *
 * Its revenue accounts take the tax out by themselves, so they get what a document charges with its tax, and a document
 * with two taxes cannot be told to them. A batch has only what is booked in euros, as an exchange rate of today is none of
 * the day of a payment. Whoever takes the file can read what it lacks, and why.
 */
import { sql } from "drizzle-orm";
import { Array, DateTime, Effect, Number, Option, pipe, Result, Schema, Stream, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { Batch, type BooksFilter, type BooksView, mostOmissions } from "#domain/Books";
import { CalendarDate } from "#domain/CalendarDate";
import { NotFound, Refused } from "#domain/Errors";
import { memberStates } from "#domain/EuropeanUnion";
import { CorrectionId } from "#domain/Ids";
import type { Datev } from "#domain/Settings";
import { type Span, spanOf } from "#domain/Spans";
import * as TaxId from "#domain/TaxId";
import { CountryCode } from "#domain/Text";
import * as Sheets from "#localization/Sheets";

import { buyerNow } from "./Bookkeeping.ts";
import { Database } from "./database/Database.ts";
import { batchFields, debtorFields } from "./DatevFields.ts";
import * as InvoiceFiles from "./documents/InvoiceFiles.ts";
import { element, required, write } from "./documents/Xml.ts";
import { accountsFor, type Asked, bookedIn, bookings, owedOn, type Posting, postingsIn } from "./Journal.ts";
import { refuse } from "./Ledger.ts";
import type { Enclosure } from "./mail/Enclosures.ts";
import type { Buyer } from "./modules/Bookkeeper.ts";
import { Office, present } from "./Operation.ts";
import { wordingFor } from "./Wording.ts";

const two = (part: number) => String.padStart(2, "0")(`${part}`);

/** The fiscal year that a day is in, by the month in which such years begin. */
const yearOf = (day: CalendarDate, begins: number) => {
  const year = globalThis.Number(String.slice(0, 4)(day));
  const month = globalThis.Number(String.slice(5, 7)(day));
  const starts = month >= begins ? year : year - 1;
  return {
    first: CalendarDate.make(`${starts}-${two(begins)}-01`),
    next: CalendarDate.make(`${starts + 1}-${two(begins)}-01`),
  };
};

/** Whether DATEV can take the days of a span in one file. */
const standingOf = (datev: Datev | null, { from, until }: Span): BooksView["datev"] =>
  datev === null ? "not_set_up" : until < yearOf(from, datev.yearBegins).next ? "ready" : "two_years";

const decodeBatch = Schema.decodeUnknownEffect(Schema.Struct({ batch: Batch }));

/** What the file for DATEV has of some days, and what it lacks. */
const batchOf = Effect.fnUntraced(function* (span: Asked) {
  const { stream } = yield* Database;
  const rows = yield* Stream.runCollect(
    stream(sql`with ${yield* bookings(span)},
      told as (
        select (what ->> 'total')::numeric as total from bookings
        where omission is null and what ->> '_tag' in ('Invoiced', 'Debited', 'Credited')
      ),
      named as (select * from bookings where omission is not null order by day, id limit ${mostOmissions})
      select jsonb_build_object(
        'documents', (select count(*) from told),
        'total', (select coalesce(sum(total), 0) from told),
        'omissions', (select count(*) from bookings where omission is not null),
        'omitted', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'day', day::text, 'kind', what ->> '_tag', 'reason', omission,
            'document', coalesce(what ->> 'note', what ->> 'invoice', what ->> 'reference', ''),
            'amount', jsonb_build_object('amount', coalesce(what -> 'total', what -> 'amount'), 'currency', currency)
          ) order by day, id), '[]'::jsonb)
          from named
        )
      ) as batch`),
  );
  return yield* Effect.orDie(
    Effect.map(Effect.flatMap(Effect.fromOption(Array.head(rows)), decodeBatch), Struct.get("batch")),
  );
});

/** Whether the files can be made for some days, and what that for DATEV would lack. */
export const view = Effect.fn("Datev.view")(function* ({ part, ...filter }: BooksFilter) {
  const { settings, today } = yield* Office;
  const span = spanOf(filter, today);
  const datev = standingOf(settings.datev, span);
  return {
    span,
    isSetUp: settings.bookAccounts !== null,
    datev,
    hasDebtors: settings.bookAccounts?.debtors !== undefined,
    hasDocuments: settings.datev?.documents ?? false,
    batch: datev === "ready" ? yield* batchOf({ ...span, part }) : null,
  } satisfies BooksView;
});

/** The signs of Windows-1252 that are not those of Latin-1 at the same place, which DATEV reads by default. */
const windows: Readonly<Record<string, number>> = {
  "€": 0x80,
  "‚": 0x82,
  ƒ: 0x83,
  "„": 0x84,
  "…": 0x85,
  "†": 0x86,
  "‡": 0x87,
  ˆ: 0x88,
  "‰": 0x89,
  Š: 0x8a,
  "‹": 0x8b,
  Œ: 0x8c,
  Ž: 0x8e,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "˜": 0x98,
  "™": 0x99,
  š: 0x9a,
  "›": 0x9b,
  œ: 0x9c,
  ž: 0x9e,
  Ÿ: 0x9f,
};

/** A text in Windows-1252. What it cannot write becomes a question mark. */
const windows1252 = (text: string): Uint8Array =>
  Uint8Array.from(Array.fromIterable(text), (sign) => {
    const code = pipe(
      sign,
      String.codePointAt(0),
      Option.getOrElse(() => 0x3f),
    );
    return code < 0x80 || Number.between({ minimum: 0xa0, maximum: 0xff })(code) ? code : (windows[sign] ?? 0x3f);
  });

/** A number with the comma that DATEV reads. */
const decimal = (text: string) => String.replace(".", ",")(text);

/** A text, which DATEV tells from a number by its quotes. */
const quoted = (text: string, longest?: number): Sheets.Field => ({ text, isQuoted: true, longest });

/** How DATEV wants its files. */
const forDatev: Sheets.Target = { delimiter: ";", mark: null, encode: windows1252 };

/** How many signs DATEV takes at most in the fields for what people have written, which can be longer. */
const limits: Readonly<Record<string, number>> = {
  Buchungstext: 60,
  "Name (Adressattyp Unternehmen)": 50,
  "Name (Adressattyp keine Angabe)": 50,
  Kurzbezeichnung: 15,
  Straße: 36,
  Adresszusatz: 36,
  Ort: 30,
  "E-Mail": 60,
  Ansprechpartner: 40,
};

const digits = (day: CalendarDate) => String.replaceAll("-", "")(day);

/**
 * A document number as DATEV takes it: some signs, and at most 36 of them. An apostrophe is none of these, so it loses a
 * sign at its beginning by which a spreadsheet would take it for a formula.
 */
const documentOf = (number: string) =>
  pipe(number, String.replace(/[^\w$&%*+\-/]/g, ""), String.replace(/^[+-]+/, ""), String.slice(0, 36));

/** The days that a file is about, with the numbers of the consultant and the client, and the words of DATEV, which are German. */
const readied = Effect.fnUntraced(function* ({ part, ...filter }: BooksFilter) {
  const { settings, today } = yield* Office;
  const span = spanOf(filter, today);
  const numbers = yield* Effect.fromNullishOr(settings.datev).pipe(
    Effect.mapError(() => new Refused({ rule: "datev_not_set_up" })),
  );
  if (standingOf(numbers, span) === "two_years") return yield* refuse("datev_span_in_two_years");
  return {
    asked: { ...span, part } satisfies Asked,
    numbers,
    wording: yield* wordingFor({ language: "de", timeZone: null, region: CountryCode.make("DE") }, settings),
  };
});

/** What a file is, and, if it has postings, of which days these are. */
interface Kind {
  readonly category: number;
  readonly version: number;
  readonly name: string;
  readonly days: Span | null;
}

/** What is given of the fields of a row, by their titles. */
type Given = Readonly<Record<string, string>>;

/** A file of DATEV: a header that says whose it is, the titles of its fields, and its rows. */
const written = Effect.fnUntraced(function* (
  { category, days, name, version }: Kind,
  { asked, numbers }: Effect.Success<ReturnType<typeof readied>>,
  fields: string,
  rows: ReadonlyArray<Given>,
) {
  const { now, settings } = yield* Office;
  const accounts = yield* accountsFor(asked);
  const created = DateTime.toParts(DateTime.setZone(now, settings.timeZone));
  const header = [
    quoted("EXTF"),
    "700",
    `${category}`,
    quoted(name),
    `${version}`,
    `${created.year}${two(created.month)}${two(created.day)}${two(created.hour)}${two(created.minute)}${two(created.second)}${String.padStart(3, "0")(`${created.millisecond}`)}`,
    "",
    quoted(""),
    quoted(""),
    quoted(""),
    `${numbers.consultant}`,
    `${numbers.client}`,
    digits(yearOf(asked.from, numbers.yearBegins).first),
    `${accounts.receivable.length}`,
    ...(days === null
      ? ["", "", quoted(""), quoted(""), "", "", "", quoted("")]
      : [
          digits(days.from),
          digits(days.until),
          quoted(`wsctl ${digits(days.from)} ${digits(days.until)}`),
          quoted(""),
          "1",
          "0",
          "0",
          quoted("EUR"),
        ]),
    "",
    quoted(""),
    "",
    "",
    quoted(""),
    "",
    "",
    quoted(""),
    quoted(""),
  ];
  const titles = Array.map(String.split(fields, ";"), (field) => ({
    title: String.replaceAll('"', "")(field),
    isText: String.startsWith('"')(field),
  }));
  const rowOf = (given: Given) =>
    Array.map(titles, ({ isText, title }): Sheets.Field => {
      const text = given[title] ?? "";
      return isText ? quoted(text, limits[title]) : text;
    });
  const lines: ReadonlyArray<ReadonlyArray<Sheets.Field>> = [
    header,
    Array.map(titles, Struct.get("title")),
    ...Array.map(rows, rowOf),
  ];
  return {
    name: `EXTF_${String.replace(/\W+/g, "_")(name)}_${digits(asked.from)}_${digits(asked.until)}.csv`,
    type: "text/csv; charset=windows-1252",
    content: Sheets.written(Stream.fromIterable(lines), forDatev),
  };
});

/** The postings of some days as a batch. Each names its document in the archive if the documents go there as well. */
export const batch = Effect.fn("Datev.batch")(function* (filter: BooksFilter) {
  const ready = yield* readied(filter);
  const { asked, numbers, wording } = ready;
  const postings = yield* postingsIn(asked, true, wording);
  const given = ({ abroad, amount, credit, day, debit, document, issued, text }: Posting): Given => ({
    "Umsatz (ohne Soll/Haben-Kz)": decimal(Amount.format(amount, 2)),
    "Soll/Haben-Kennzeichen": "S",
    Konto: debit,
    "Gegenkonto (ohne BU-Schlüssel)": credit,
    Belegdatum: `${String.slice(8, 10)(day)}${String.slice(5, 7)(day)}`,
    "Belegfeld 1": documentOf(document),
    Buchungstext: text,
    Beleglink: numbers.documents === true && issued !== null ? `BEDI "${issued}"` : "",
    "EU-Land u. UStID (Bestimmung)": abroad?.place ?? "",
    "EU-Steuersatz (Bestimmung)":
      abroad === null || abroad.rate === null ? "" : decimal((abroad.rate / 1000).toFixed(2)),
  });
  return yield* written(
    { category: 21, version: 13, name: "Buchungsstapel", days: asked },
    ready,
    batchFields,
    Array.map(postings, given),
  );
});

/** By which number DATEV knows a language. It knows no others. */
const languages: Readonly<Record<string, string>> = { de: "1", fr: "4", en: "5", es: "10", it: "19" };

const addressOf = (where: Buyer["where"]): Given => {
  if (where === null) return {};
  // Of some nobody knows more than the country.
  if (where.lines === undefined) return { Land: where.country };
  const [street = "", ...others] = where.lines;
  const code = String.replace(/\s/g, "")(where.postcode);
  // DATEV takes a postcode of digits alone.
  const isCode = /^\d{0,10}$/.test(code);
  return {
    Straße: street,
    Adresszusatz: Array.join(others, ", "),
    Postleitzahl: isCode ? code : "",
    Ort: isCode ? where.locality : `${where.postcode} ${where.locality}`,
    Land: where.country,
  };
};

/**
 * The customers who have an account of their own and something in the batch, as debtors with their names and addresses of
 * today. Of whoever was erased nothing is known any more, and DATEV keeps what it has.
 */
export const debtors = Effect.fn("Datev.debtors")(function* (filter: BooksFilter) {
  const ready = yield* readied(filter);
  const accounts = yield* accountsFor(ready.asked);
  if (accounts.debtors === undefined) return yield* refuse("debtors_not_set_up");
  const { read } = yield* Database;
  const booked = yield* bookings(ready.asked);
  const found = yield* read.query.customers.findMany({
    where: {
      RAW: ({ id }) => sql`${id} in (with ${booked} select customer_id from bookings where omission is null)`,
    },
    orderBy: { number: "asc" },
  });
  const known = yield* Effect.forEach(found, (stored) =>
    Effect.option(
      Effect.flatMap(present(stored), (customer) =>
        Effect.map(buyerNow(customer), (buyer) => ({ ...buyer, language: customer.language })),
      ),
    ),
  );
  const rows = Array.filterMap(
    Array.getSomes(known),
    ({ company, email, language, name, number, phone, taxId, where }) => {
      const account = owedOn(accounts, number);
      if (account === accounts.receivable) return Result.failVoid;
      const isCompany = String.isNonEmpty(company);
      const member = Option.filter(TaxId.read(taxId, where?.country ?? null), ({ country }) =>
        Array.contains(memberStates, country),
      );
      return Result.succeed({
        Konto: account,
        // A name is one field here, and DATEV has one for whoever says neither that they are a person nor a company.
        [isCompany ? "Name (Adressattyp Unternehmen)" : "Name (Adressattyp keine Angabe)"]: isCompany ? company : name,
        Adressattyp: isCompany ? "2" : "0",
        Kurzbezeichnung: isCompany ? company : name,
        "EU-Land": Option.match(member, { onNone: () => "", onSome: Struct.get("prefix") }),
        "EU-UStID": Option.match(member, { onNone: () => "", onSome: Struct.get("digits") }),
        ...addressOf(where),
        // With the plus that it begins with, a spreadsheet would reckon with it.
        Telefon: String.replace(/^\+/, "00")(phone ?? ""),
        "E-Mail": email ?? "",
        "Kunden-/Lief.-Nr.": `${number}`,
        Sprache: languages[Array.headNonEmpty(String.split(language, "-"))] ?? "",
        Ansprechpartner: isCompany ? name : "",
      } satisfies Given);
    },
  );
  return yield* written(
    { category: 16, version: 5, name: "Debitoren/Kreditoren", days: null },
    ready,
    debtorFields,
    rows,
  );
});

/** One of the three levels of the archive: a category, a folder in it, or a register in that. */
const level = (id: 1 | 2 | 3, name: string) => required("level", { id: `${id}`, name });

/** So many documents DATEV takes at once. */
const mostDocuments = 5000;

/**
 * The invoices and notes of some days for the archive of Unternehmen online: their PDFs, and a list that tells the folder
 * and the ID of each, by which the postings name it. Those that are missing in the batch are in it, as somebody books them
 * by hand.
 */
export const documents = Effect.fn("Datev.documents")(function* (filter: BooksFilter) {
  const { asked, wording } = yield* readied(filter);
  const { now, settings } = yield* Office;
  const issued = Array.filterMap(yield* bookedIn(asked), ({ day, id, what }) => {
    if (!("charges" in what)) return Result.failVoid;
    const isInvoice = what._tag === "Invoiced";
    return Result.succeed({
      id,
      day,
      number: isInvoice ? what.invoice : what.note,
      of: isInvoice
        ? ({ _tag: "Invoice", id: what.invoiceId } as const)
        : ({ _tag: "Correction", id: CorrectionId.make(id) } as const),
    });
  });
  if (issued.length > mostDocuments) return yield* refuse("documents_too_many");
  if (!Array.isReadonlyArrayNonEmpty(issued)) return yield* new NotFound();
  const names = InvoiceFiles.distinctNames(
    Array.map(issued, ({ number }) => `${String.replace(/[^\w-]/g, "")(number)}.pdf`),
  );
  const listed = Array.zip(issued, names);
  const { day, hour, minute, month, second, year } = DateTime.toParts(DateTime.setZone(now, settings.timeZone));
  const namespace = "http://xml.datev.de/bedi/tps/document/v06.0";
  const list = write(
    element(
      "archive",
      {
        xmlns: namespace,
        "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
        "xsi:schemaLocation": `${namespace} Document_v060.xsd`,
        version: "6.0",
        generatingSystem: "wsctl",
      },
      element(
        "header",
        {},
        element("date", {}, `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}:${two(second)}`),
      ),
      element(
        "content",
        {},
        ...Array.map(listed, ([{ day: on, id }, name]) =>
          required(
            "document",
            // It is filed, and not put among what is still to be booked.
            { guid: id, processID: "2" },
            required("extension", { "xsi:type": "File", name }),
            required(
              "repository",
              {},
              level(1, "Buchführung"),
              level(2, `IMPORT ${String.slice(0, 4)(on)} RA`),
              level(
                3,
                `${String.slice(5, 7)(on)} ${wording.format.monthName(globalThis.Number(String.slice(5, 7)(on)))}`,
              ),
            ),
          ),
        ),
      ),
    ),
  );
  const files = Stream.make<ReadonlyArray<Enclosure>>({
    name: "document.xml",
    type: "application/xml",
    content: new TextEncoder().encode(list),
  }).pipe(
    Stream.concat(
      Stream.mapEffect(Stream.fromIterable(listed), ([{ of }, name]) =>
        Effect.map(InvoiceFiles.pdfOf(of), (pdf): Enclosure => ({ ...pdf, name })),
      ),
    ),
    InvoiceFiles.archive,
  );
  // It is read after the request is answered.
  const context = yield* Effect.context<Stream.Services<typeof files>>();
  return {
    name: `DATEV_Belege_${digits(asked.from)}_${digits(asked.until)}.zip`,
    type: "application/zip",
    content: Stream.provideContext(files, context),
  };
});
