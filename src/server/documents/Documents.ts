/**
 * Invoices, what corrects them, quotes, statements and tickets as files: what is written on them, in the language and with
 * the customs of their reader.
 */
import {
  Array,
  DateTime,
  Effect,
  Function,
  HashSet,
  Layer,
  Match,
  Option,
  Order,
  Predicate,
  type Redacted,
  Stream,
  String,
  Struct,
} from "effect";
import type { SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";

import * as Amount from "#domain/Amount";
import { codeOf } from "#domain/BankTransfers";
import * as CalendarDate from "#domain/CalendarDate";
import type { DataPart } from "#domain/CustomerData";
import type { Printed } from "#domain/CustomFields";
import type { Period } from "#domain/Cycle";
import type { OwnInvoicesInFile } from "#domain/Documents";
import { type BankDetails, type Description, type Syntax, syntaxesOf } from "#domain/Electronic";
import { NotFound, Refused } from "#domain/Errors";
import type {
  ClearanceId,
  CorrectionId,
  CustomerId,
  InvoiceId,
  PayableId,
  PayoutId,
  QuoteId,
  TicketId,
  TransactionId,
} from "#domain/Ids";
import type { Language } from "#domain/Language";
import { type LookFile, paperLogoOf } from "#domain/Look";
import type { Party } from "#domain/Party";
import type { ShownDocument } from "#domain/Preview";
import type { Rate } from "#domain/Rate";
import type { AnyReport, Cell, CellKind, ReportFilter } from "#domain/Reports";
import { companyAccount, companyCountry, type Settings } from "#domain/Settings";
import type { SpanFilter } from "#domain/Spans";
import * as Tax from "#domain/Tax";
import { isThroughShop } from "#domain/TaxNumbers";
import type { CountryCode } from "#domain/Text";
import type { DocumentKind } from "#domain/Vocabulary";
import { cellText, moduleName, paymentName, wayOf } from "#localization/Cells";
import { wholeLine } from "#localization/Contents";
import type { Messages } from "#localization/Messages";
import { labelOf } from "#localization/Reports";
import { shownText } from "#localization/Shown";
import { statusName } from "#localization/Statuses";
import { depositOf, detailsOf, itemized, linesOf, settlementOf, shown, sumsOf } from "#localization/Sums";
import { taxIdLine, taxIdOf } from "#localization/TaxId";

import * as BankTransfers from "../BankTransfers.ts";
import * as Books from "../Books.ts";
import type * as Clearances from "../Clearances.ts";
import * as Corrections from "../Corrections.ts";
import * as CustomerData from "../CustomerData.ts";
import { atOnce, Database, type Failure } from "../database/Database.ts";
import { given } from "../database/Search.ts";
import * as Electronic from "../Electronic.ts";
import * as Issuing from "../Issuing.ts";
import { type Invoice, movementFrom, refuse } from "../Ledger.ts";
import * as Look from "../Look.ts";
import { type Enclosure, Enclosures, nothing } from "../mail/Enclosures.ts";
import { fill } from "../mail/Template.ts";
import * as Modules from "../Modules.ts";
import {
  Account,
  accountWording,
  type Answers,
  asked,
  type Herald,
  type Inquirer,
  inquiry,
  ofAccount,
  Office,
  officeWording,
} from "../Operation.ts";
import * as OwnAccount from "../OwnAccount.ts";
import * as Payables from "../Payables.ts";
import * as PaymentLinks from "../PaymentLinks.ts";
import * as Payments from "../Payments.ts";
import { isNameBelow } from "../Places.ts";
import type { Registry } from "../plugins/Registry.ts";
import * as Quotes from "../Quotes.ts";
import * as Reports from "../Reports.ts";
import * as SampleInvoices from "../SampleInvoices.ts";
import type { Vault } from "../security/Vault.ts";
import * as Site from "../Site.ts";
import type { Storage } from "../stores/Storage.ts";
import * as Support from "../Support.ts";
import { type Reads, type Wording, wordingFor } from "../Wording.ts";
import { cii } from "./Cii.ts";
import * as DataTables from "./DataTables.ts";
import { Printer } from "./Printer.ts";
import { type Fact, type Printable, type Sheet, type Table, tabled } from "./Sheet.ts";

/** Where paper has the format “Letter”, by the data of Unicode. Everywhere else it is A4. */
const lettered = HashSet.fromIterable(String.split("BZ CA CL CO CR GT MX NI PA PH PR SV US VE", " "));

const papers = { A4: "A4", Letter: "LETTER" } as const;

/** Lines under each other, without those that say nothing. */
const under = (...lines: ReadonlyArray<string>) => Array.join(Array.filter(lines, String.isNonEmpty), "\n");

/** Everything of a document that depends only on who writes to whom, and on whether money is to come. */
const letterhead = Effect.fnUntraced(function* ({
  awaited = [],
  buyer,
  language,
  seller,
  settings,
  wording: { format, messages, translate },
}: {
  readonly settings: Settings;
  readonly buyer: Omit<Party, "area">;
  readonly seller: Party;
  readonly language: Language;
  readonly wording: Wording;
  /** What a transfer says, if something is still to be paid. Otherwise nobody needs to know where the money goes. */
  readonly awaited?: ReadonlyArray<Fact>;
}) {
  const { url } = yield* Site.Site;
  const {
    companyEmail,
    companyPhone,
    companyRegistration,
    companyWebsite,
    documentFooter,
    documentHeader,
    documentPaper,
  } = settings;
  // The country is told to those who are in another one.
  const isAbroad = buyer.country !== seller.country;
  const placed = ({ address, country }: Pick<Party, "address" | "country">) => {
    if (country === null || !isAbroad) return address;
    // What begins with the largest part of an address begins with the country.
    return isNameBelow(country, address)
      ? [format.country(country), ...address]
      : [...address, format.country(country)];
  };
  const { document } = messages;
  const { addressed } = document;
  const { company, name } = buyer;
  const sender = { name: seller.name, lines: placed(seller) };
  // Only whom the letter is for is addressed: the person, or else the company.
  const recipient = [
    ...(company === "" ? [] : [name === "" ? addressed(company, "company") : company]),
    ...(name === "" ? [] : [addressed(name, "person")]),
  ];
  const isBelow = buyer.country !== null && isNameBelow(buyer.country, buyer.address);
  return {
    form: "letter",
    language,
    pages: document.page("{page}", "{pages}"),
    paper:
      documentPaper !== "reader"
        ? papers[documentPaper]
        : HashSet.has(lettered, buyer.country ?? seller.country ?? "")
          ? "LETTER"
          : "A4",
    header:
      translate(documentHeader) ||
      Array.join([(companyWebsite ?? url).host, ...(companyEmail === null ? [] : [companyEmail])], "   "),
    seller: sender,
    buyer: isBelow ? [...placed(buyer), ...recipient] : [...recipient, ...placed(buyer)],
    foot: Array.filter(
      [
        under(sender.name, ...sender.lines),
        under(
          seller.taxId === "" ? "" : taxIdLine(seller, messages),
          companyRegistration === "" ? "" : document.field(document.register, companyRegistration),
          companyEmail ?? "",
          companyPhone === null ? "" : format.phone(companyPhone),
          translate(documentFooter),
        ),
        Array.isReadonlyArrayEmpty(awaited)
          ? ""
          : under(document.payTo, ...Array.map(awaited, ({ label, value }) => document.field(label, value))),
      ],
      String.isNonEmpty,
    ),
  } satisfies Partial<Sheet>;
});

/** What a transfer says to the account that is known without one, if the operator wants it on paper. */
const accountRows = (account: BankDetails | null, reference: string, wording: Wording): ReadonlyArray<Fact> =>
  account === null ? [] : BankTransfers.rowsOf({ payee: OwnAccount.payeeOf(account), reference }, wording);

/** Where the money goes, line by line, and what a banking app reads instead of these. */
interface Awaited {
  readonly rows: ReadonlyArray<Fact>;
  readonly code: string | null;
}

const asideOf = ({ payTo, transfer }: Messages["document"], { code, rows }: Awaited): Sheet["aside"] =>
  Array.isReadonlyArrayEmpty(rows)
    ? null
    : { title: payTo, rows, code: code === null ? null : { label: transfer.code, text: code } };

/**
 * Where the money for an invoice goes that is still to be paid. The account that the company has named stands there
 * whatever way was chosen, as it always takes money.
 */
const awaitedFor = Effect.fnUntraced(function* (
  { customerId, id, number }: Pick<Invoice, "customerId" | "id" | "number">,
  wording: Wording,
) {
  const { settings } = yield* Office;
  if (!settings.documentsNameAccount) return { rows: [], code: null, text: "" };
  const expected = yield* ofAccount(customerId)(BankTransfers.expected(id));
  const plain = yield* Site.plainReader;
  return Option.match(expected, {
    onNone: () => ({ rows: accountRows(companyAccount(settings), number ?? "", wording), code: null, text: "" }),
    onSome: (transfer) => ({
      rows: BankTransfers.rowsOf(transfer, wording),
      code: Option.getOrNull(codeOf(transfer)),
      text: plain(wording.translate(transfer.text)),
    }),
  });
});

/** What is told of whoever buys beside their address: the tax number, and the custom fields that documents print. */
const buyerFacts = (buyer: Party, wording: Wording, fields: ReadonlyArray<Printed> = []): ReadonlyArray<Fact> => [
  ...(buyer.taxId === "" ? [] : [taxIdOf(buyer, wording.messages)]),
  ...Array.map(fields, ({ name, value }) => ({ label: wording.translate(name), value: shownText(wording, value) })),
];

/** That the tax of another country goes there by way of the one-stop shop, if a document charges such a one. */
const shopNote = (seller: Party, taxedIn: CountryCode | null, { format, messages }: Wording): string =>
  taxedIn !== null && isThroughShop(seller, taxedIn) ? messages.document.throughShop(format.country(taxedIn)) : "";

/** What the law of India wants on a tax invoice besides: where it is supplied, and whether the buyer owes the tax. */
const indianFacts = (
  invoice: Pick<Invoice, "buyer" | "reverseCharge" | "seller">,
  { messages: { document, vocabulary } }: Wording,
): ReadonlyArray<Fact> => {
  const place = Issuing.supplyPlaceOf(invoice);
  return place === ""
    ? []
    : [
        { label: document.supplyPlace, value: place },
        { label: document.onReverseCharge, value: vocabulary.answer[invoice.reverseCharge ? "yes" : "no"] },
      ];
};

/** The column with the rate of each line, if they have different ones. */
const rateColumn = (lines: ReadonlyArray<{ readonly taxRate: Rate | null }>, { format, messages }: Wording) => {
  const isThere = Array.some(lines, ({ taxRate }) => taxRate !== null);
  return {
    column: isThere ? [{ title: messages.document.anyTax, kind: "number" as const }] : [],
    cell: ({ taxRate }: (typeof lines)[number]) => (isThere ? [taxRate === null ? "" : format.rate(taxRate)] : []),
  };
};

/** The title of a document with its number, which a draft does not have yet. */
const headed = ({ document }: Messages, title: string, number: string): string =>
  number === "" ? title : document.numbered(title, number);

const titled = (title: string, text: string): Sheet["notes"] => (text === "" ? null : { title, text });

const pointsOf = (millimetres: number): number => (millimetres / 25.4) * 72;
/** In millimetres. A higher logo is made narrower, so that the address below it stays in the window of the envelope. */
const highestLogo = 25;

/** The room that the logo of the operator takes. */
export const roomFor = ({ height, width: wide }: LookFile, { documentLogoWidth }: Settings) => {
  const width = Math.min(documentLogoWidth, (highestLogo * wide) / height);
  return { width: pointsOf(width), height: pointsOf((width * height) / wide) };
};

/** The logo of the operator. */
const stationery = Effect.gen(function* () {
  const { settings } = yield* Office;
  const file = paperLogoOf(settings);
  if (file === null) return { logo: null };
  const { content, type } = yield* Effect.orDie(Look.content(file.id));
  const picture = `data:image/${type};base64,${Base64.encode(yield* Stream.mkUint8Array(content))}`;
  return { logo: { picture, ...roomFor(file, settings) } };
});

/** A name as a file can have it. */
export const fileName = String.replace(/[^\p{L}\p{M}\p{N}._]+/gu, "-");

/** The name of a file of print. */
export const printName = (name: string): string => `${fileName(name)}.pdf`;

/** All that a file is printed from. */
interface Ready {
  readonly name: string;
  readonly printable: Printable;
}

/** Prints what is ready. It takes its time, so nobody waits for that with an account that is locked. */
export const print = Effect.fnUntraced(function* ({ name, printable }: Ready) {
  const printer = yield* Printer;
  return {
    name: printName(name),
    type: "application/pdf",
    content: yield* printer.print(printable),
  } satisfies Enclosure;
});

/** Sheets for one file, which carries the e-invoice of a document that is a Factur-X. */
const ready = Effect.fnUntraced(function* (
  name: string,
  sheets: Array.NonEmptyReadonlyArray<Sheet>,
  electronic: Description | null,
) {
  const facturX = electronic?.format === "facturx" ? cii(electronic) : null;
  return { name, printable: { stationery: yield* stationery, sheets, facturX } } satisfies Ready;
});

/** Prints sheets into one file. */
export const printed = (...all: Parameters<typeof ready>) => Effect.flatMap(ready(...all), print);

/** The name that the operator wants for the file of a document. */
export const nameOf = (
  { companyName, documentFileName }: Settings,
  { day, number, sorted = number, title }: Pick<Sheet, "day" | "number" | "sorted" | "title">,
) => fill(documentFileName, { title, number: sorted, date: day, company: companyName });

/** Prints a document alone, with its e-invoice if it has one. */
export const publish = Effect.fnUntraced(function* (electronic: Description | null, sheet: Sheet) {
  const { settings } = yield* Office;
  return yield* printed(nameOf(settings, sheet), [sheet], electronic);
});

/** A document as it is printed, and its e-invoice if it has one. */
interface Issued {
  readonly sheet: Sheet;
  readonly electronic: Description | null;
  /** What a national system for invoices is still to say before the customer may have it. */
  readonly awaits: ClearanceId | null;
}

/** The last that a national system was told of a document. */
type Cleared = Pick<Clearances.Clearance, "id" | "isHeld" | "mark">;
const awaitedBy = (cleared: Cleared | undefined) => (cleared?.isHeld === true ? cleared.id : null);

/** Gives staff any document, and a customer one that no system is still to take. */
const freeFor = (customerId: CustomerId | undefined, awaits: ClearanceId | null) =>
  customerId === undefined || awaits === null ? Effect.void : Effect.fail(new Refused({ rule: "document_held" }));

/** What a system wants to be read on a document. */
const stampOf = (cleared: Cleared | undefined): Sheet["stamp"] => {
  const mark = cleared?.mark ?? null;
  return mark === null || mark.code === "" ? null : Struct.pick(mark, ["above", "below", "code", "isOnTop"]);
};
const stampFacts = (cleared: Cleared | undefined): ReadonlyArray<Fact> => cleared?.mark?.facts ?? [];

/** The e-invoice of a document as its recipient gets it: a Factur-X is its file of print, and the others are XML. */
export const electronicOf = Effect.fnUntraced(function* ({ electronic, sheet }: Omit<Issued, "awaits">) {
  const { settings } = yield* Office;
  if (electronic === null) return Option.none<Enclosure>();
  return Option.some(
    electronic.format === "facturx"
      ? yield* publish(electronic, sheet)
      : Electronic.fileOf(electronic, "ubl", fileName(nameOf(settings, sheet))),
  );
});

/**
 * What goes with a mail about a document: its file of print, which is a Factur-X for those who receive that, and the
 * XRechnung beside it for those who receive that. Peppol delivers the e-invoice by itself.
 */
const filesOf = Effect.fnUntraced(function* (document: Omit<Issued, "awaits">) {
  const { electronic, sheet } = document;
  const pdf = yield* publish(electronic, sheet);
  return electronic?.format === "xrechnung" ? [pdf, ...Option.toArray(yield* electronicOf(document))] : [pdf];
});

/** The e-invoice of a document in a syntax, named as its file of print is. */
const electronicFile = Effect.fnUntraced(function* (
  electronic: Description | null,
  syntax: Syntax,
  { buyer, language }: Pick<Invoice, "buyer" | "language">,
  kind: DocumentKind,
) {
  if (electronic === null || !Array.contains(syntaxesOf(electronic), syntax)) return yield* new NotFound();
  const { settings } = yield* Office;
  const { messages } = yield* wordingFor({ language, region: buyer.country, timeZone: null }, settings);
  const title = messages.vocabulary.documentKind[kind];
  return Electronic.fileOf(
    electronic,
    syntax,
    fileName(nameOf(settings, { title, number: electronic.number, day: electronic.issuedOn })),
  );
});

/** The time during which something was supplied: from the first day of all lines to the last. */
const suppliedDuring = (
  items: ReadonlyArray<Pick<Invoice["items"][number], "periodEnd" | "periodStart">>,
): Option.Option<Period> => {
  const [starts, ends] = [
    Array.filter(Array.map(items, Struct.get("periodStart")), Predicate.isNotNull),
    Array.filter(Array.map(items, Struct.get("periodEnd")), Predicate.isNotNull),
  ];
  return Array.isReadonlyArrayNonEmpty(starts) && Array.isReadonlyArrayNonEmpty(ends)
    ? Option.some({ start: Array.min(starts, Order.String), end: Array.max(ends, Order.String) })
    : Option.none();
};

/** An invoice in the language that it is written in. Customers do not see what has no number yet. */
export const invoiceSheet = Effect.fn("Documents.invoiceSheet")(function* (id: InvoiceId, customerId?: CustomerId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { allocations, clearances, corrections, customer, electronic, items, replaces, ...invoice } = yield* asked(
    read.query.invoices.findFirst({
      where: {
        id,
        customerId: given(customerId),
        ...(customerId === undefined ? {} : { number: { isNotNull: true } }),
      },
      with: {
        customer: { columns: {}, with: { money: { columns: { code: true, decimals: true } } } },
        items: {
          columns: {
            description: true,
            about: true,
            fields: true,
            amount: true,
            taxable: true,
            taxClassId: true,
            tax: true,
            code: true,
            periodStart: true,
            periodEnd: true,
          },
          where: { correctionId: { isNull: true } },
          orderBy: { id: "asc" },
        },
        corrections: { columns: { kind: true, number: true, total: true }, orderBy: { id: "asc" } },
        replaces: { columns: { number: true }, orderBy: { id: "asc" } },
        allocations: {
          with: { transaction: true },
          orderBy: { transactionId: "asc" },
        },
        clearances: {
          columns: { id: true, isHeld: true, mark: true },
          where: { correctionId: { isNull: true } },
          orderBy: { id: "desc" },
          limit: 1,
        },
      },
    }),
  );
  const [cleared] = clearances;
  const {
    buyer,
    credit,
    dueAsIssued,
    dueOn,
    fields,
    isFinal,
    language,
    notes,
    paid,
    paidOn,
    proforma,
    purchaseOrder,
    seller,
    status,
    total,
  } = invoice;
  const currency = customer.money;
  const payments = Array.map(allocations, ({ amount, transaction }) => movementFrom(transaction, amount));
  const wording = yield* wordingFor({ language, region: buyer.country, timeZone: null }, settings);
  const { format, messages } = wording;
  const naming = { modules: yield* Modules.namedOpenly, translate: wording.translate };
  const { document } = messages;
  const money = (amount: Amount.Amount) => format.money({ amount, currency });
  const policy = Corrections.policyOf(invoice);
  const title = isFinal || Predicate.isNull(proforma) ? document.invoice : document.proforma;
  const number = invoice.number ?? "";
  const sums = [
    ...sumsOf(
      {
        ...Struct.pick(invoice, ["subtotal", "total"]),
        currency,
        taxes: Tax.charges(invoice, wording.translate),
        taxInclusive: policy.inclusive,
      },
      wording,
    ),
    // Once nothing is left to pay, the total is what counts.
    ...Array.filter(
      settlementOf({ corrections, credit, currency, paid, payments, status, total }, wording),
      ({ isTotal }) => !isTotal || status === "unpaid",
    ),
  ];
  const left = Array.findLast(sums, ({ isTotal }) => isTotal);
  // Its account is asked only for what is still to come. Once nothing is, it may be erased.
  const isAwaited = status === "unpaid";
  const awaited = isAwaited ? yield* awaitedFor(invoice, wording) : null;
  const charge = isAwaited ? yield* ofAccount(invoice.customerId)(Payments.chargeOf(invoice)) : null;
  const lines = itemized(
    invoice,
    Array.zipWith(items, Tax.ratesByLine(policy, items), (item, taxRate) => ({ ...item, taxRate })),
    wording,
  );
  const rates = rateColumn(lines, wording);
  const isTimed = Array.some(lines, ({ period }) => period !== "");
  const sheet = {
    ...(yield* letterhead({ buyer, seller, language, settings, wording })),
    day: invoice.issuedOn,
    title,
    number,
    heading: headed(messages, title, number),
    mark:
      status === "unpaid" && Option.isSome(left)
        ? document.field(document.balance, left.value.value)
        : status === "paid" && Predicate.isNotNull(paidOn)
          ? document.field(document.paidOn, format.day(paidOn))
          : messages.vocabulary.invoiceStatus[status],
    facts: [
      { label: document.invoicedOn, value: format.day(invoice.issuedOn) },
      { label: document.dueOn, value: format.day(dueAsIssued ?? dueOn) },
      ...(dueAsIssued === null || dueAsIssued >= dueOn || status !== "unpaid"
        ? []
        : [{ label: document.extendedTo, value: format.day(dueOn) }]),
      ...(charge === null
        ? []
        : [
            { label: document.chargeOn, value: format.day(charge.day) },
            { label: document.method, value: charge.method.label },
          ]),
      ...(isFinal && Predicate.isNotNull(proforma) ? [{ label: document.proforma, value: proforma }] : []),
      ...(Array.isReadonlyArrayEmpty(replaces)
        ? []
        : [
            { label: document.replaces, value: format.list(Array.map(replaces, ({ number: former }) => former ?? "")) },
          ]),
      ...Array.map(Option.toArray(suppliedDuring(items)), (period) => ({
        label: document.supplied,
        value: format.period(period),
      })),
      ...(purchaseOrder === "" ? [] : [{ label: document.purchaseOrder, value: purchaseOrder }]),
      ...buyerFacts(buyer, wording, fields),
      ...indianFacts(invoice, wording),
      ...stampFacts(cleared),
      { label: document.currency, value: currency.code },
    ],
    subject: "",
    introduction: isFinal && Predicate.isNotNull(invoice.past) ? document.past : "",
    items: {
      columns: [
        { title: document.description, kind: "name" },
        ...(isTimed ? [{ title: document.period, kind: "word" as const }] : []),
        { title: document.quantity, kind: "number" },
        { title: document.unitPrice, kind: "number" },
        ...rates.column,
        { title: document.amount, kind: "number" },
      ],
      rows: Array.map(lines, ({ amount, period, quantity, taxRate, unitPrice, what }) => [
        what,
        ...(isTimed ? [period] : []),
        format.number(quantity),
        unitPrice === null ? "" : money(unitPrice),
        ...rates.cell({ taxRate }),
        money(amount),
      ]),
      total: null,
    },
    sums,
    aside: awaited === null ? null : asideOf(document, awaited),
    stamp: stampOf(cleared),
    further: tabled(
      document.payments,
      [
        { title: document.day, kind: "word" },
        { title: document.method, kind: "word" },
        { title: document.reference, kind: "text" },
        { title: document.amount, kind: "number" },
      ],
      Array.map(payments, (moved) => [
        format.day(moved.paidOn),
        wayOf(moved, messages, naming),
        moved.reference,
        money(moved.amount),
      ]),
    ),
    notes: titled(
      document.notes,
      Array.join(
        Array.filter([notes, shopNote(seller, policy.taxedIn, wording), awaited?.text ?? ""], String.isNonEmpty),
        "\n\n",
      ),
    ),
    acceptAt: "",
    signing: null,
    talk: [],
  } satisfies Sheet;
  return { sheet, electronic, awaits: awaitedBy(cleared) } satisfies Issued;
}, atOnce);

/** The document of an invoice. */
export const invoicePdf = (id: InvoiceId, customerId?: CustomerId) =>
  Effect.flatMap(invoiceSheet(id, customerId), ({ awaits, electronic, sheet }) =>
    Effect.andThen(freeFor(customerId, awaits), publish(electronic, sheet)),
  );

/** The e-invoice of an invoice. Only those of accounts that receive e-invoices have one. */
export const invoiceXml = Effect.fn("Documents.invoiceXml")(function* (
  id: InvoiceId,
  syntax: Syntax,
  customerId?: CustomerId,
) {
  const { read } = yield* Database;
  const invoice = yield* asked(
    read.query.invoices.findFirst({
      where: { id, customerId: given(customerId) },
      columns: { buyer: true, electronic: true, language: true },
      with: {
        clearances: {
          columns: { id: true },
          where: { correctionId: { isNull: true }, isHeld: true },
          orderBy: { id: "desc" },
          limit: 1,
        },
      },
    }),
  );
  yield* freeFor(customerId, invoice.clearances[0]?.id ?? null);
  return yield* electronicFile(invoice.electronic, syntax, invoice, "invoice");
});

/** A made-up document, on which staff see how theirs look before they have any. */
export const sampleSheet = Effect.fn("Documents.sampleSheet")(function* (kind: ShownDocument["_tag"]) {
  const { settings, today } = yield* Office;
  const { language } = settings;
  const wording = yield* wordingFor({ language, region: companyCountry(settings), timeZone: null }, settings);
  const { format, messages } = wording;
  const { document } = messages;
  const { currency, number, product, taxInclusive, ...sold } = yield* SampleInvoices.sample(wording);
  const price = format.money({ amount: sold.price, currency });
  const title = {
    Invoice: document.invoice,
    Quote: document.quote,
    CreditNote: messages.vocabulary.documentKind.credit_note,
  }[kind];
  const isInvoice = kind === "Invoice";
  const isNote = kind === "CreditNote";
  const signed = isNote ? Amount.negate : Function.identity<Amount.Amount>;
  const amount = format.money({ amount: signed(sold.price), currency });
  const account = yield* OwnAccount.receiving(null);
  const code =
    account === null
      ? Option.none()
      : codeOf({ payee: OwnAccount.payeeOf(account), amount: { amount: sold.total, currency }, reference: number });
  const awaited = { rows: accountRows(account, number, wording), code: Option.getOrNull(code) };
  return {
    ...(yield* letterhead({
      buyer: {
        name: messages.mail.sample.customer,
        company: "",
        taxId: "",
        country: companyCountry(settings),
        address: [],
      },
      seller: Issuing.sellerOf(settings, language),
      language,
      settings,
      wording,
    })),
    day: today,
    title,
    number,
    heading: headed(messages, title, number),
    mark: isInvoice ? document.field(document.balance, format.money({ amount: sold.total, currency })) : "",
    facts: [
      { label: document.issuedOn, value: format.day(today) },
      ...(isInvoice ? [{ label: document.dueOn, value: format.day(CalendarDate.addDays(today, 14)) }] : []),
      { label: document.currency, value: currency.code },
    ],
    subject: "",
    introduction: "",
    items: {
      columns: [
        { title: document.description, kind: "name" },
        ...(isInvoice ? [{ title: document.period, kind: "word" as const }] : []),
        ...(isNote
          ? []
          : [
              { title: document.quantity, kind: "number" as const },
              { title: document.unitPrice, kind: "number" as const },
            ]),
        { title: document.amount, kind: "number" },
      ],
      rows: [
        [
          product,
          ...(isInvoice
            ? [format.period({ start: today, end: CalendarDate.addMonths(today, 1, CalendarDate.dayOfMonth(today)) })]
            : []),
          ...(isNote ? [] : [format.number(1), price]),
          amount,
        ],
      ],
      total: null,
    },
    sums: sumsOf(
      {
        currency,
        subtotal: signed(sold.subtotal),
        taxes: Array.map(sold.taxes, (tax) => ({ ...tax, amount: signed(tax.amount), base: signed(tax.base) })),
        taxInclusive,
        total: signed(sold.total),
      },
      wording,
    ),
    aside: isInvoice && settings.documentsNameAccount ? asideOf(document, awaited) : null,
    stamp: null,
    further: [],
    notes: null,
    acceptAt: "",
    signing: null,
    talk: [],
  } satisfies Sheet;
});

/** A credit note or debit note, in the language of the invoice that it corrects. */
export const correctionSheet = Effect.fn("Documents.correctionSheet")(function* (
  id: CorrectionId,
  customerId?: CustomerId,
) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { added, clearances, credited, invoice, ...correction } = yield* asked(
    read.query.corrections.findFirst({
      where: { id, invoice: { customerId: given(customerId) } },
      with: {
        added: { orderBy: { id: "asc" } },
        credited: { with: { item: true }, orderBy: { itemId: "asc" } },
        clearances: { columns: { id: true, isHeld: true, mark: true }, orderBy: { id: "desc" }, limit: 1 },
        invoice: {
          with: {
            customer: { columns: {}, with: { money: { columns: { code: true, decimals: true } } } },
            corrections: { columns: { kind: true, number: true, total: true }, orderBy: { id: "asc" } },
            allocations: { with: { transaction: true }, orderBy: { transactionId: "asc" } },
          },
        },
      },
    }),
  );
  const [cleared] = clearances;
  const { buyer, fields, language, seller } = invoice;
  const currency = invoice.customer.money;
  const wording = yield* wordingFor({ language, region: buyer.country, timeZone: null }, settings);
  const { format, messages } = wording;
  const { document } = messages;
  const policy = Corrections.policyOf(invoice);
  const lines = [
    ...Array.map(added, Struct.pick(["amount", "code", "description", "fields", "tax", "taxable", "taxClassId"])),
    ...Array.map(credited, ({ amount, item }) => ({
      amount,
      ...Struct.pick(item, ["code", "description", "fields", "tax", "taxable", "taxClassId"]),
    })),
  ];
  const listed = shown(invoice, lines, wording);
  const rated = Array.zipWith(listed, Tax.ratesByLine(policy, listed), (line, taxRate) => ({ ...line, taxRate }));
  const rates = rateColumn(rated, wording);
  // What is taken back is negative, as in the lists, so that nobody takes it for something to pay.
  const signed = (amount: Amount.Amount) => Corrections.changeOf(correction.kind, amount);
  const title = messages.vocabulary.documentKind[correction.kind];
  const payments = Array.map(invoice.allocations, ({ amount, transaction }) => movementFrom(transaction, amount));
  const settled = settlementOf(
    { ...Struct.pick(invoice, ["corrections", "credit", "paid", "status", "total"]), currency, payments },
    wording,
  );
  const left = Array.last(settled);
  const sheet = {
    ...(yield* letterhead({
      buyer,
      seller,
      language,
      settings,
      wording,
      awaited: invoice.status === "unpaid" ? (yield* awaitedFor(invoice, wording)).rows : [],
    })),
    day: correction.issuedOn,
    title,
    number: correction.number,
    heading: headed(messages, title, correction.number),
    mark: "",
    facts: [
      { label: document.issuedOn, value: format.day(correction.issuedOn) },
      { label: document.corrects, value: invoice.number ?? "" },
      { label: document.invoicedOn, value: format.day(invoice.issuedOn) },
      ...(correction.reason === "" ? [] : [{ label: document.reason, value: correction.reason }]),
      ...buyerFacts(buyer, wording, fields),
      ...indianFacts(invoice, wording),
      ...stampFacts(cleared),
      { label: document.currency, value: currency.code },
    ],
    subject: "",
    introduction: "",
    items: {
      columns: [
        { title: document.description, kind: "name" },
        ...rates.column,
        { title: document.amount, kind: "number" },
      ],
      rows: Array.map(rated, (line) => [
        linesOf(line, seller, wording),
        ...rates.cell(line),
        format.money({ amount: signed(line.amount), currency }),
      ]),
      total: null,
    },
    sums: sumsOf(
      {
        subtotal: signed(correction.subtotal),
        total: signed(correction.total),
        currency,
        taxes: Array.map(Tax.charges(correction, wording.translate), ({ amount, base, ...charged }) => ({
          ...charged,
          amount: signed(amount),
          base: signed(base),
        })),
        taxInclusive: policy.inclusive,
      },
      wording,
    ),
    aside: null,
    stamp: stampOf(cleared),
    // What the invoice comes to with everything that corrects it, what was paid of it, and what is left.
    further: [
      {
        title: document.corrected,
        table: {
          columns: [
            { title: headed(messages, document.invoice, invoice.number ?? ""), kind: "text" },
            { title: document.amount, kind: "number" },
          ],
          rows: [
            [document.total, format.money({ amount: invoice.total, currency })],
            ...Array.map(Array.dropRight(settled, 1), ({ label, value }) => [label, value]),
          ],
          total: Option.getOrNull(Option.map(left, ({ label, value }) => [label, value])),
        },
      },
    ],
    notes: titled(document.notes, shopNote(seller, policy.taxedIn, wording)),
    acceptAt: "",
    signing: null,
    talk: [],
  } satisfies Sheet;
  return { sheet, electronic: correction.electronic, awaits: awaitedBy(cleared) } satisfies Issued;
}, atOnce);

/** The document of a credit note or debit note. */
export const correctionPdf = (id: CorrectionId, customerId?: CustomerId) =>
  Effect.flatMap(correctionSheet(id, customerId), ({ awaits, electronic, sheet }) =>
    Effect.andThen(freeFor(customerId, awaits), publish(electronic, sheet)),
  );

/** The e-invoice of a credit note or debit note, which it has if its invoice has one. */
export const correctionXml = Effect.fn("Documents.correctionXml")(function* (
  id: CorrectionId,
  syntax: Syntax,
  customerId?: CustomerId,
) {
  const { read } = yield* Database;
  const { clearances, electronic, invoice, kind } = yield* asked(
    read.query.corrections.findFirst({
      where: { id, invoice: { customerId: given(customerId) } },
      columns: { electronic: true, kind: true },
      with: {
        clearances: { columns: { id: true }, where: { isHeld: true }, orderBy: { id: "desc" }, limit: 1 },
        invoice: { columns: { buyer: true, language: true } },
      },
    }),
  );
  yield* freeFor(customerId, clearances[0]?.id ?? null);
  return yield* electronicFile(electronic, syntax, invoice, kind);
});

/** What was written for a national system for invoices about a document, for staff to keep, or to bring it there themselves. */
export const clearanceFile = Effect.fn("Documents.clearanceFile")(function* (id: ClearanceId) {
  const { read } = yield* Database;
  const { content, document } = yield* asked(
    read.query.clearances.findFirst({ where: { id }, columns: { content: true, document: true } }),
  );
  if (content === null) return yield* new NotFound();
  const [ending, type] = String.startsWith("<")(String.trimStart(content))
    ? (["xml", "application/xml"] as const)
    : (["json", "application/json"] as const);
  return { name: `${fileName(document.number)}.${ending}`, type, content: new TextEncoder().encode(content) };
});

/** A quote in the language of its reader. Customers do not see what was not sent yet. */
export const quoteSheet = Effect.fn("Documents.quoteSheet")(function* (id: QuoteId, customerId?: CustomerId) {
  const { settings } = yield* Office;
  const { buyer, held, own, side, wording } = yield* Quotes.find(id, { customerId });
  const { format, messages } = wording;
  const { document } = messages;
  const money = (amount: Amount.Amount) => format.money({ amount, currency: own.currency });
  const party = Issuing.buyerOf(buyer);
  // It waits for an answer. Whoever has no account gets the address of the page by mail.
  const isOpen = own.stage === "delivered";
  const page = isOpen && side._tag === "Customer" ? yield* Site.quotePage(id) : null;
  const planned = depositOf(own, wording);
  const rates = rateColumn(own.lines, wording);
  return {
    ...(yield* letterhead({
      buyer: party,
      seller: own.seller,
      language: buyer.language,
      settings,
      wording,
    })),
    day: own.createdOn,
    title: document.quote,
    number: own.number,
    heading: headed(messages, document.quote, own.number),
    mark: isOpen ? "" : messages.vocabulary.quoteStage[own.stage],
    facts: [
      { label: document.quotedOn, value: format.day(own.createdOn) },
      { label: document.validUntil, value: format.day(own.validUntil) },
      ...(own.contact === null ? [] : [{ label: document.contact, value: own.contact }]),
      ...buyerFacts(party, wording),
      { label: document.currency, value: own.currency.code },
    ],
    subject: own.subject,
    introduction: own.introduction,
    items: {
      columns: [
        { title: document.description, kind: "name" },
        { title: document.quantity, kind: "number" },
        { title: document.unitPrice, kind: "number" },
        { title: document.discount, kind: "number" },
        ...rates.column,
        { title: document.amount, kind: "number" },
      ],
      rows: Array.map(own.lines, (line) => [
        Array.join([line.description, ...detailsOf(line, own, wording)], "\n"),
        format.number(line.quantity),
        money(line.unitPrice),
        line.discount === 0 ? "" : format.rate(line.discount),
        ...rates.cell(line),
        money(line.amount),
      ]),
      total: null,
    },
    sums: sumsOf(own, wording),
    aside: Array.isReadonlyArrayEmpty(planned) ? null : { title: document.schedule, rows: planned, code: null },
    stamp: null,
    further: tabled(
      document.steps,
      [
        { title: document.step, kind: "text" },
        { title: document.begins, kind: "text" },
        { title: document.takes, kind: "word" },
      ],
      Array.map(own.steps, ({ begins, name, takes }) => [name, begins, takes]),
    ),
    notes: titled(document.notes, own.notes),
    acceptAt: page === null ? "" : document.field(document.acceptOnline, `${page.host}${page.pathname}`),
    // Whoever accepts an order reads on its page what the lines do not say of it, so nobody signs only these.
    signing: isOpen && held === null ? { place: document.signedAt, name: document.signature } : null,
    talk: [],
  } satisfies Sheet;
}, atOnce);

/** The document of a quote. */
export const quotePdf = (id: QuoteId, customerId?: CustomerId) =>
  Effect.flatMap(quoteSheet(id, customerId), (sheet) => publish(null, sheet));

/** The statement of the account for some days, in the language of the customer. */
const statementSheet = Effect.fn("Documents.statementSheet")(function* (filter: SpanFilter) {
  const { settings, today } = yield* Office;
  const { customer } = yield* Account;
  const { closing, lines, opening, span } = yield* Books.statement(filter);
  const wording = yield* accountWording;
  const { format, messages } = wording;
  const { document, statement: own } = messages;
  const naming = { modules: yield* Modules.namedOpenly, translate: wording.translate };
  const period = format.span(span);
  const money = (amount: Amount.Amount) => format.money({ ...closing, amount });
  const written = (amount: Amount.Amount) => (amount === 0 ? "" : money(amount));
  const debitOf = ({ amount }: (typeof lines)[number]) => Amount.max(amount.amount, Amount.zero);
  const creditOf = ({ amount }: (typeof lines)[number]) => Amount.max(Amount.negate(amount.amount), Amount.zero);
  const [debit, credit] = [Amount.sumAll(Array.map(lines, debitOf)), Amount.sumAll(Array.map(lines, creditOf))];
  const buyer = Issuing.buyerOf(customer);
  return {
    ...(yield* letterhead({
      buyer,
      seller: Issuing.sellerOf(settings, customer.language),
      language: customer.language,
      settings,
      wording,
      awaited:
        closing.amount > 0 && settings.documentsNameAccount
          ? accountRows(yield* OwnAccount.receiving(customer.gateway), "", wording)
          : [],
    })),
    day: CalendarDate.min(span.until, today),
    title: own.title,
    number: period,
    sorted: `${span.from}-${span.until}`,
    heading: own.title,
    mark:
      closing.amount === 0
        ? ""
        : closing.amount > 0
          ? document.field(document.balance, format.money(closing))
          : document.field(document.credit, money(Amount.negate(closing.amount))),
    facts: [
      { label: own.period, value: period },
      { label: document.issuedOn, value: format.day(today) },
      ...buyerFacts(buyer, wording),
      { label: document.currency, value: closing.currency.code },
    ],
    subject: "",
    introduction: "",
    items: {
      columns: [
        { title: document.day, kind: "word" },
        { title: own.what, kind: "text" },
        { title: own.debit, kind: "number" },
        { title: own.credit, kind: "number" },
        { title: own.balance, kind: "number" },
      ],
      rows: [
        [format.day(span.from), own.opening, "", "", format.money(opening)],
        ...Array.map(lines, (line) => [
          format.day(line.day),
          wholeLine(wording, naming, line),
          written(debitOf(line)),
          written(creditOf(line)),
          format.money(line.balance),
        ]),
      ],
      // The sums below have it.
      total: null,
    },
    sums: [
      { label: own.opening, value: format.money(opening), isTotal: false },
      { label: own.debit, value: money(debit), isTotal: false },
      { label: own.credit, value: money(Amount.negate(credit)), isTotal: false },
      { label: own.closing, value: format.money(closing), isTotal: true },
    ],
    aside: null,
    stamp: null,
    further: [],
    notes: null,
    acceptAt: "",
    signing: null,
    talk: [],
  } satisfies Sheet;
}, atOnce);

/** The document of a statement. */
export const statementPdf = (filter: SpanFilter) =>
  Effect.flatMap(statementSheet(filter), (sheet) => publish(null, sheet));

/** How a column of a report stands on paper. */
const reportColumns: Partial<Record<CellKind, Table["columns"][number]["kind"]>> = {
  Count: "number",
  Decimal: "number",
  Money: "number",
  Rate: "number",
  Record: "text",
  Text: "text",
};

/** A report with its sums and all of its rows, for whoever reads it on paper. */
export const reportPdf = Effect.fn("Documents.reportPdf")(function* (
  name: AnyReport,
  filter: ReportFilter,
  { language, timeZone }: Omit<Reads, "region">,
) {
  const { settings, today } = yield* Office;
  const { parts, period, rows, sums, until } = yield* Reports.whole(name, filter);
  const wording = yield* wordingFor({ language, timeZone, region: companyCountry(settings) }, settings);
  const { format, messages } = wording;
  const { document, report, statement: own } = messages;
  const described = (yield* Reports.describedIn(wording))(name);
  const modules = yield* Modules.named;
  const written = (cell: Cell) => cellText(cell, wording, modules);
  const seller = Issuing.sellerOf(settings, language);
  const sheet: Sheet = {
    ...(yield* letterhead({ buyer: seller, seller, language, settings, wording })),
    form: "list",
    buyer: [],
    day: today,
    title: described.title,
    number: period === null ? format.day(until) : format.span(period),
    heading: described.title,
    mark: "",
    facts: [
      ...(period === null ? [] : [{ label: own.period, value: format.span(period) }]),
      { label: document.issuedOn, value: format.day(today) },
      ...Array.map(parts, ({ cell, scope }) => ({ label: report.column[scope], value: written(cell) })),
    ],
    subject: "",
    introduction: described.about,
    items: {
      columns: Array.map(described.columns, ({ kind, label }) => ({
        title: label,
        kind: reportColumns[kind] ?? "word",
      })),
      rows: Array.map(rows, Array.map(written)),
      total: null,
    },
    sums: Array.flatMap(sums, ({ cells, column }) =>
      column === null
        ? []
        : Array.map(cells, (cell) => ({ label: labelOf(described, column), value: written(cell), isTotal: false })),
    ),
    aside: null,
    stamp: null,
    further: [],
    notes: null,
    acceptAt: "",
    signing: null,
    talk: [],
  };
  return yield* printed(`${Reports.fileNameOf(name)}-${until}`, [sheet], null);
});

/** Whose receipt it has to be, and for the part of which invoice it is, if not for all of the payment. */
interface Received {
  readonly customerId?: CustomerId;
  readonly invoiceId?: InvoiceId | undefined;
}

/** What says that money has come from a customer, and what it was for. What went out, or never moved, has none. */
const receiptSheet = Effect.fn("Documents.receiptSheet")(function* (
  id: TransactionId,
  { customerId, invoiceId }: Received,
) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const ofPart = {
    columns: { amount: true },
    with: { allocations: { where: { invoiceId: given(invoiceId) }, columns: { amount: true } } },
  } as const;
  const { allocations, credit, customer, gateway, method, paidOn, reference, refunds, strikes, ...payment } =
    yield* asked(
      read.query.transactions.findFirst({
        where: { id, customerId: given(customerId), amount: { gt: Amount.zero }, isStruck: false },
        with: {
          customer: { with: { money: { columns: { code: true, decimals: true } } } },
          allocations: {
            where: { invoiceId: given(invoiceId) },
            with: { invoice: { columns: { number: true } } },
            orderBy: { invoiceId: "asc" },
          },
          credit: { columns: { amount: true } },
          refunds: ofPart,
          strikes: { ...ofPart, where: { isStruck: false } },
        },
      }),
    );
  if (invoiceId !== undefined && Array.isReadonlyArrayEmpty(allocations)) return yield* new NotFound();
  const amount = invoiceId === undefined ? payment.amount : Amount.sumAll(Array.map(allocations, Struct.get("amount")));
  const { language, money: currency } = customer;
  const buyer = Issuing.buyerOf(customer);
  const wording = yield* wordingFor({ language, region: buyer.country, timeZone: null }, settings);
  const { format, messages } = wording;
  const { document, vocabulary } = messages;
  const naming = { modules: yield* Modules.namedOpenly, translate: wording.translate };
  const money = (part: Amount.Amount) => format.money({ amount: part, currency });
  const gone = [...refunds, ...strikes];
  const refunded = Amount.sumAll(
    Array.map(invoiceId === undefined ? gone : Array.flatMap(gone, Struct.get("allocations")), Struct.get("amount")),
  );
  const rest = Amount.subtract(amount, Amount.sumAll(Array.map(allocations, Struct.get("amount"))));
  const isCredit = Array.isReadonlyArrayNonEmpty(credit);
  return {
    ...(yield* letterhead({ buyer, seller: Issuing.sellerOf(settings, language), language, settings, wording })),
    day: paidOn,
    title: document.receipt,
    number: reference,
    heading: document.receipt,
    mark: money(Amount.sum(amount, refunded)),
    facts: [
      { label: document.day, value: format.day(paidOn) },
      { label: document.method, value: paymentName({ gateway, method }, naming) },
      { label: document.reference, value: reference },
      ...buyerFacts(buyer, wording),
    ],
    subject: "",
    introduction: "",
    items: {
      columns: [
        { title: document.description, kind: "text" },
        { title: document.amount, kind: "number" },
      ],
      rows: [
        ...Array.map(allocations, ({ amount: part, invoice }) => [
          headed(messages, document.invoice, invoice.number ?? ""),
          money(part),
        ]),
        ...(rest === 0 ? [] : [[isCredit ? document.toCredit : vocabulary.transactionKind.payment, money(rest)]]),
      ],
      total: null,
    },
    sums: [
      ...(refunded === 0
        ? []
        : [
            { label: document.paid, value: money(amount), isTotal: false },
            { label: document.refunded, value: money(refunded), isTotal: false },
          ]),
      { label: document.total, value: money(Amount.sum(amount, refunded)), isTotal: true },
    ],
    aside: null,
    stamp: null,
    further: [],
    notes: null,
    acceptAt: "",
    signing: null,
    talk: [],
  } satisfies Sheet;
}, atOnce);

/** The document of a receipt. */
export const receiptPdf = (id: TransactionId, whose: Received = {}) =>
  Effect.flatMap(receiptSheet(id, whose), (sheet) => publish(null, sheet));

/** The invoice about a payout of commission, which the operator has written in the place of the affiliate. */
const selfBillingSheet = Effect.fn("Documents.selfBillingSheet")(function* (id: PayoutId, customerId?: CustomerId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { payout, ...bill } = yield* asked(
    read.query.selfBillings.findFirst({
      where: { payoutId: id, payout: { affiliate: { customerId: given(customerId) } } },
      with: {
        payout: {
          with: {
            affiliate: {
              columns: {},
              with: {
                customer: { columns: {}, with: { money: { columns: { code: true, decimals: true } } } },
              },
            },
          },
        },
      },
    }),
  );
  const { amount, paidOn, reference } = payout;
  const { electronic, language, number, recipient, reverseCharge, supplier } = bill;
  const currency = payout.affiliate.customer.money;
  const wording = yield* wordingFor({ language, region: supplier.country, timeZone: null }, settings);
  const { format, messages } = wording;
  const { document, vocabulary } = messages;
  const title = vocabulary.documentKind.self_billing;
  const tax = Tax.taxesOf(bill);
  const sheet = {
    ...(yield* letterhead({ buyer: supplier, seller: recipient, language, settings, wording })),
    day: bill.issuedOn,
    title,
    number,
    heading: headed(messages, title, number),
    mark: document.field(document.paidOn, format.day(paidOn)),
    facts: [
      { label: document.issuedOn, value: format.day(bill.issuedOn) },
      {
        label: document.supplied,
        value: format.period({ start: bill.startsOn, end: CalendarDate.addDays(bill.endsOn, 1) }),
      },
      reference === null
        ? { label: document.method, value: document.toCredit }
        : { label: document.reference, value: reference },
      ...buyerFacts(supplier, wording),
      { label: document.currency, value: currency.code },
    ],
    subject: "",
    introduction: "",
    items: {
      columns: [
        { title: document.description, kind: "name" },
        { title: document.amount, kind: "number" },
      ],
      rows: [[document.commission, format.money({ amount, currency })]],
      total: null,
    },
    sums: sumsOf(
      {
        subtotal: amount,
        total: Amount.sum(amount, tax),
        currency,
        taxes: Tax.charges(bill, wording.translate),
        taxInclusive: false,
      },
      wording,
    ),
    aside: null,
    further: [],
    notes: titled(document.notes, tax === 0 && !reverseCharge ? document.untaxedSupply : ""),
    acceptAt: "",
    signing: null,
    stamp: null,
    talk: [],
  } satisfies Sheet;
  return { sheet, electronic, awaits: null } satisfies Issued;
}, atOnce);

/** The document of such an invoice. */
export const selfBillingPdf = (id: PayoutId, customerId?: CustomerId) =>
  Effect.flatMap(selfBillingSheet(id, customerId), ({ electronic, sheet }) => publish(electronic, sheet));

/** What was said in a ticket, in the language of whoever asked. Notes and what was held back stay with the staff. */
export const ticketPdf = Effect.fn("Documents.ticketPdf")(function* (id: TicketId) {
  const { settings } = yield* Office;
  const ticket = yield* atOnce(Support.staffView(id));
  const { closedAt, language, lastReplyAt, number, requester, status, subject } = ticket;
  const wording = yield* wordingFor({ language, region: null, timeZone: null }, settings);
  const { format, messages, translate } = wording;
  const { document, vocabulary } = messages;
  const asks = requester._tag === "Customer" ? (requester.contact ?? requester) : requester;
  const seller = Issuing.sellerOf(settings, language);
  const shared = Array.filter(ticket.replies, ({ held, internal }) => !held && !internal);
  // The operator can have the latest first on the pages, but paper is read from the top.
  const said = Array.sortWith(shared, ({ id: reply }) => reply, String.Order);
  const plain = yield* Site.plainReader;
  return yield* printed(
    Array.join([document.ticket, number], " "),
    [
      {
        ...(yield* letterhead({
          buyer: {
            name: asks.name,
            company: requester._tag === "Customer" && requester.name !== asks.name ? requester.name : "",
            address: [asks.email],
            country: null,
            taxId: "",
          },
          seller,
          language,
          settings,
          wording,
        })),
        day: CalendarDate.ofInstant(DateTime.setZone(lastReplyAt, settings.timeZone)),
        title: document.ticket,
        number,
        heading: headed(messages, document.ticket, number),
        mark: statusName(wording, status),
        facts: [
          { label: vocabulary.ticketField.department, value: translate(ticket.department) },
          { label: document.openedAt, value: format.instant(ticket.createdAt) },
          ...(closedAt === null ? [] : [{ label: document.closedAt, value: format.instant(closedAt) }]),
        ],
        subject,
        introduction: "",
        items: null,
        sums: [],
        aside: null,
        stamp: null,
        further: [],
        notes: null,
        acceptAt: "",
        signing: null,
        talk: Array.map(said, ({ attachments, author, createdAt: at, message, name, notation }) => ({
          name: name ?? (author === "staff" ? seller.name : asks.name),
          when: format.instant(at),
          text: notation === "markdown" ? plain(message) : message,
          files: Array.isReadonlyArrayEmpty(attachments)
            ? ""
            : document.files(format.list(Array.map(attachments, Struct.get("name"))), format.count(attachments.length)),
        })),
      },
    ],
    null,
  );
});

/** What tax authorities have said of the numbers of the account, as evidence for whoever asks why no tax was charged. */
export const taxIdPdf = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { customer } = yield* Account;
  const wording = yield* officeWording;
  const { format, messages, translate } = wording;
  const { document } = messages;
  const { states, ...own } = document.taxIds;
  const checks = yield* read.query.taxIdChecks.findMany({
    where: { customerId: customer.id },
    orderBy: { id: "desc" },
  });
  if (!Array.isReadonlyArrayNonEmpty(checks)) return yield* new NotFound();
  const { checkedAt } = checks[0];
  const naming = { modules: yield* Modules.named, translate };
  const { company, name } = customer;
  return yield* publish(null, {
    ...(yield* letterhead({
      // The company keeps it, and sends it to nobody.
      buyer: { name: "", company: "", address: [], country: null, taxId: "" },
      seller: Issuing.sellerOf(settings, settings.language),
      language: settings.language,
      settings,
      wording,
    })),
    day: CalendarDate.ofInstant(DateTime.setZone(checkedAt, settings.timeZone)),
    title: own.title,
    number: customer.taxId,
    heading: own.title,
    mark: "",
    facts: [
      { label: own.customer, value: under(company, name) },
      ...(customer.taxId === "" ? [] : [taxIdOf(Issuing.buyerOf(customer), messages)]),
    ],
    subject: "",
    introduction: "",
    items: {
      columns: [
        { title: own.checkedAt, kind: "word" },
        { title: document.taxId.vat, kind: "word" },
        { title: own.result, kind: "word" },
        { title: own.registered, kind: "text" },
        { title: own.authority, kind: "word" },
        { title: own.reference, kind: "word" },
      ],
      rows: Array.map(checks, (check) => [
        format.instant(check.checkedAt),
        check.number,
        states[check.isValid === null ? "silent" : check.isValid ? "confirmed" : "unknown"],
        under(check.name, check.address),
        moduleName(check.authority, naming),
        check.reference,
      ]),
      total: null,
    },
    sums: [],
    aside: null,
    stamp: null,
    further: [],
    notes: null,
    acceptAt: "",
    signing: null,
    talk: [],
  });
}).pipe(atOnce, Effect.withSpan("Documents.taxIdPdf"));

/** Some parts of what is kept about the customer, for people to read. Who asked for it is in the log. */
export const dataSheet = Effect.fn("Documents.dataSheet")(function* (parts: ReadonlyArray<DataPart>) {
  const { customer } = yield* Account;
  const { settings, today } = yield* Office;
  const name = yield* CustomerData.taken(parts);
  const wording = yield* accountWording;
  const { format, messages } = wording;
  const { data, day } = messages.document;
  const { column } = messages.report;
  const { language } = customer;
  const buyer = Issuing.buyerOf(customer);
  const seller = Issuing.sellerOf(settings, language);
  const counts = yield* CustomerData.counts;
  const sheet = {
    ...(yield* letterhead({ buyer, seller, language, settings, wording })),
    ...(yield* DataTables.read(parts, wording, seller.name)),
    day: today,
    title: data.title,
    number: "",
    heading: data.title,
    mark: "",
    facts: [
      { label: day, value: format.day(today) },
      { label: column.email, value: customer.email },
      ...(customer.phone === null ? [] : [{ label: column.phone, value: format.phone(customer.phone) }]),
      { label: column.language, value: format.language(language) },
      ...buyerFacts(buyer, wording),
    ],
    subject: "",
    introduction: data.about,
    items: {
      columns: [
        { title: column.contents, kind: "text" },
        { title: data.records, kind: "number" },
      ],
      rows: Array.map(parts, (part) => [messages.vocabulary.dataPart[part], format.number(counts[part])]),
      total: null,
    },
    sums: [],
    aside: null,
    stamp: null,
    notes: null,
    acceptAt: "",
    signing: null,
  } satisfies Sheet;
  return yield* ready(name, [sheet], null);
});

/** The document of an invoice of the account. */
export const ownInvoicePdf = (id: InvoiceId) => Effect.flatMap(Account, ({ customer }) => invoicePdf(id, customer.id));

/** Several invoices of the account in one file. */
export const ownInvoicesPdf = Effect.fn("Documents.ownInvoicesPdf")(function* ({ invoices }: OwnInvoicesInFile) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { format, messages } = yield* accountWording;
  const found = yield* read.query.invoices.findMany({
    columns: { id: true },
    where: { id: { in: [...invoices] }, customerId: customer.id, number: { isNotNull: true } },
    orderBy: { issuedOn: "asc", id: "asc" },
  });
  const documents = yield* Effect.forEach(found, ({ id }) => invoiceSheet(id));
  const sheets = Array.map(
    Array.filter(documents, ({ awaits }) => awaits === null),
    Struct.get("sheet"),
  );
  if (!Array.isReadonlyArrayNonEmpty(sheets)) {
    return yield* Array.isReadonlyArrayNonEmpty(documents) ? refuse("document_held") : new NotFound();
  }
  // Factur-X is one invoice in one file.
  const called = messages.document.invoices(format.count(sheets.length));
  return yield* printed(`${called}-${sheets[0].number}-${Array.lastNonEmpty(sheets).number}`, sheets, null);
});

/** All invoices of a link in one file. */
export const sharedPdf = Effect.fn("Documents.sharedPdf")(function* (token: Redacted.Redacted) {
  const { customerId, ids } = yield* PaymentLinks.invoicesOf(token);
  return yield* ofAccount(customerId)(ownInvoicesPdf({ invoices: ids }));
});

/** One of the invoices of a link, which gets at no other of the customer. */
const sharedInvoice = Effect.fnUntraced(function* (token: Redacted.Redacted, id: InvoiceId) {
  const { customerId, ids } = yield* PaymentLinks.invoicesOf(token);
  return Array.contains(ids, id) ? customerId : yield* new NotFound();
});
export const sharedInvoicePdf = Effect.fn("Documents.sharedInvoicePdf")(function* (
  token: Redacted.Redacted,
  id: InvoiceId,
) {
  return yield* invoicePdf(id, yield* sharedInvoice(token, id));
});
export const sharedInvoiceXml = Effect.fn("Documents.sharedInvoiceXml")(function* (
  token: Redacted.Redacted,
  id: InvoiceId,
  syntax: Syntax,
) {
  return yield* invoiceXml(id, syntax, yield* sharedInvoice(token, id));
});

/** The document of what corrects an invoice of the account. */
export const ownCorrectionPdf = (id: CorrectionId) =>
  Effect.flatMap(Account, ({ customer }) => correctionPdf(id, customer.id));

/** The e-invoice of an invoice of the account. */
export const ownInvoiceXml = (id: InvoiceId, syntax: Syntax) =>
  Effect.flatMap(Account, ({ customer }) => invoiceXml(id, syntax, customer.id));

/** The e-invoice of what corrects an invoice of the account. */
export const ownCorrectionXml = (id: CorrectionId, syntax: Syntax) =>
  Effect.flatMap(Account, ({ customer }) => correctionXml(id, syntax, customer.id));

/** The document of a quote that the account has received. */
export const ownSelfBillingPdf = (id: PayoutId) =>
  Effect.flatMap(Account, ({ customer }) => selfBillingPdf(id, customer.id));

export const ownQuotePdf = (id: QuoteId) => Effect.flatMap(Account, ({ customer }) => quotePdf(id, customer.id));

/** The receipt for a payment of the account, or for the part that one invoice got of it. */
export const ownReceiptPdf = (id: TransactionId, invoiceId?: InvoiceId) =>
  Effect.flatMap(Account, ({ customer }) => receiptPdf(id, { customerId: customer.id, invoiceId }));

/** All invoices that somebody pays at once. */
const ofPayable = Effect.fnUntraced(function* (id: PayableId) {
  const { read } = yield* Database;
  const invoices = yield* read.query.invoices.findMany({ where: Payables.paidWith(id), columns: { id: true } });
  return yield* Effect.forEach(invoices, (invoice) => invoiceSheet(invoice.id));
});

/** The invoices that some money has paid. */
const ofMoney = Effect.fnUntraced(function* (id: TransactionId) {
  const { read } = yield* Database;
  const { allocations } = yield* asked(
    read.query.transactions.findFirst({
      where: { id, isStruck: false },
      with: {
        allocations: {
          where: { invoice: { status: "paid" } },
          columns: { invoiceId: true },
          orderBy: { invoiceId: "asc" },
        },
      },
    }),
  );
  return yield* Effect.forEach(allocations, ({ invoiceId }) => invoiceSheet(invoiceId));
});

/** Sends a document with the messages about it, unless the operator wants mails without files. */
export const enclosures = Layer.effect(
  Enclosures,
  Effect.gen(function* () {
    type Sources = Database | Herald | Inquirer | Registry | SecureRandom.SecureRandom | Site.Site | Storage | Vault;
    const services = yield* Effect.context<Printer | Sources>();
    type Reading<A> = Effect.Effect<A, NotFound | Failure, Answers | Office | Sources>;
    const made = (documents: Reading<ReadonlyArray<Issued>>) =>
      Effect.zipWith(Office, documents, (office, found) => ({
        awaits: Array.filter(Array.map(found, Struct.get("awaits")), Predicate.isNotNull),
        make: Effect.forEach(found, filesOf).pipe(
          Effect.map(Array.flatten),
          Effect.orDie,
          Effect.provideService(Office, office),
          Effect.provide(services),
        ),
      })).pipe(
        inquiry,
        Effect.catchTag("NotFound", () => Effect.succeed(nothing)),
        Effect.orDie,
        Effect.provide(services),
      );
    const some = (documents: Reading<ReadonlyArray<Issued>>) =>
      made(Effect.flatMap(Office, ({ settings }) => (settings.mailsCarryDocuments ? documents : Effect.succeed([]))));
    const one = (document: Reading<Issued>) => some(Effect.map(document, Array.of));
    const none = Effect.succeed(nothing);
    // Only what is issued has an e-invoice.
    const plain = (sheet: Reading<Sheet>) =>
      one(Effect.map(sheet, (read) => ({ sheet: read, electronic: null, awaits: null })));
    const invoiceOf = ({ invoiceId }: { readonly invoiceId: InvoiceId }) => one(invoiceSheet(invoiceId));
    const noteOf = ({ correctionId }: { readonly correctionId: CorrectionId | null }) =>
      Predicate.isNull(correctionId) ? none : one(correctionSheet(correctionId));
    // There is none for an affiliate who gets no invoices about commission.
    const billOf = ({ payoutId }: { readonly payoutId: PayoutId | null }) =>
      Predicate.isNull(payoutId) ? none : one(selfBillingSheet(payoutId));
    const quoteOf = ({ quoteId }: { readonly quoteId: QuoteId }) => plain(quoteSheet(quoteId));
    return (message) =>
      Match.value(message).pipe(
        Match.tags({
          InvoiceCreated: invoiceOf,
          InvoiceReminder: invoiceOf,
          InvoiceOverdue: invoiceOf,
          InvoicePaid: invoiceOf,
          // Whoever sends it has said whether it has files.
          PaymentReminder: ({ invoices, isEnclosed }) =>
            isEnclosed ? made(Effect.forEach(invoices, (id) => invoiceSheet(id))) : none,
          PaymentRequested: ({ isEnclosed, payableId }) => (isEnclosed ? made(ofPayable(payableId)) : none),
          PaymentShared: ({ isEnclosed, linkId }) => (isEnclosed ? made(ofPayable(linkId)) : none),
          PaymentReceipt: ({ payableId }) => some(ofPayable(payableId)),
          // What staff write about an invoice takes it along as the mails of wsctl do.
          Custom: ({ about }) => (about._tag === "Invoice" ? invoiceOf({ invoiceId: about.id }) : none),
          PaymentRecorded: ({ transactionId }) => some(ofMoney(transactionId)),
          PaymentRefunded: noteOf,
          PaymentCredited: noteOf,
          CreditNoteIssued: noteOf,
          DebitNoteIssued: noteOf,
          CommissionPaid: billOf,
          PayoutSent: billOf,
          QuoteDelivered: quoteOf,
          QuoteShared: quoteOf,
          QuoteAccepted: quoteOf,
          Statement: ({ customerId, span }) => plain(ofAccount(customerId)(statementSheet(span))),
        }),
        Match.orElse(() => none),
      );
  }),
);
