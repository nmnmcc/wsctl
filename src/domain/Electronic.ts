/**
 * Electronic invoices: what an invoice, a credit note or a debit note says, as the European standard EN 16931 describes
 * it, apart from the syntax of a file. The files in UBL and in CII are both written from one such description, which is
 * made when the document is issued and kept as it was. One that would break a rule of the standard, or of what the
 * customer receives, is never made: the document is refused instead, with the rule that stands against it. For a
 * customer who receives the PDF alone, it is made for staff where the rules allow it, and nothing is refused for it.
 *
 * The comments name the business terms of the standard, such as BT-1 for the number of an invoice. The variants of Peppol
 * for some countries are made from an international model that has the same, as IBT-1.
 */
import { Array, Option, Result, Schema, SchemaTransformation, String, Struct } from "effect";

import type { Address } from "./Address.ts";
import * as Amount from "./Amount.ts";
import * as CalendarDate from "./CalendarDate.ts";
import { leavesOne } from "./CheckDigits.ts";
import type { Rule } from "./Errors.ts";
import type { TaxClassId } from "./Ids.ts";
import { LeitwegId } from "./LeitwegId.ts";
import type * as Modules from "./Modules.ts";
import { ParticipantId } from "./Peppol.ts";
import { expects, fitting } from "./Problem.ts";
import * as Rate from "./Rate.ts";
import * as Tax from "./Tax.ts";
import { bare, read } from "./TaxId.ts";
import { Code, CountryCode, CurrencyCode, OptionalLine } from "./Text.ts";
import type { Translated } from "./Translated.ts";
import type { DocumentKind } from "./Vocabulary.ts";

/**
 * What a customer receives of a document:
 *
 * - `pdf`: the PDF alone. Staff have the description as the standard alone has it.
 * - `facturx`: the PDF with the description inside in CII, as Factur-X and ZUGFeRD specify it.
 * - `xrechnung`: the description as XRechnung, which public buyers in Germany want.
 * - `peppol`: the description as Peppol BIS Billing 3.0 or as the variant of the country, delivered over the Peppol
 *   network.
 */
export const Format = Schema.Literals(["pdf", "facturx", "xrechnung", "peppol"]);
export type Format = typeof Format.Type;

/** Whether a customer has an e-invoice of a document. Those of an account that receives the PDF alone are for staff. */
export const isReceived = (einvoice: Format | null): boolean => einvoice !== null && einvoice !== "pdf";

/** What accounts can choose. Peppol sends from a Peppol ID of the operator, which it needs first. */
export const offeredFormats = ({ peppolId }: { readonly peppolId: ParticipantId | null }): ReadonlyArray<Format> =>
  peppolId === null ? Format.pick(["pdf", "facturx", "xrechnung"]).literals : Format.literals;

/**
 * The variants of Peppol for what the companies of some countries send each other: one for Australia and New Zealand, one
 * for Japan, and one for Singapore. Whoever receives there takes no other. They are made from the international model
 * of Peppol (PINT), and not from EN 16931.
 */
export const Variant = Schema.Literals(["aunz", "jp", "sg"]);
export type Variant = typeof Variant.Type;

const variants: Readonly<Record<string, Variant>> = { AU: "aunz", NZ: "aunz", JP: "jp", SG: "sg" };

/** The variant in which a company of one country writes to one of another, if both have the same. */
export const variantOf = (format: Format, seller: CountryCode | null, buyer: CountryCode | null): Variant | null => {
  const own = seller === null ? undefined : variants[seller];
  return format === "peppol" && own !== undefined && buyer !== null && variants[buyer] === own ? own : null;
};

/** What a description follows: what belongs to its format, or the variant of a country. */
type Specification = Format | Variant;

const standardAlone = { customization: "urn:cen.eu:en16931:2017", process: "" };
const international = (variant: Variant) => ({
  customization: `urn:peppol:pint:billing-1@${variant}-1`,
  process: "urn:peppol:bis:billing",
});

/**
 * BT-24, the specification that a description follows, and BT-23, the process in which it is sent. Factur-X follows the
 * standard alone, as the description does that only staff have.
 */
const identifiers: Readonly<Record<Specification, { readonly customization: string; readonly process: string }>> = {
  pdf: standardAlone,
  facturx: standardAlone,
  xrechnung: {
    customization: "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0",
    process: "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0",
  },
  peppol: {
    customization: "urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0",
    process: "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0",
  },
  aunz: international("aunz"),
  jp: international("jp"),
  sg: international("sg"),
};

/** How a description names what it follows. */
export const identifiersOf = ({ format, variant }: Pick<Description, "format" | "variant">) =>
  identifiers[variant ?? format];

/**
 * The list that a code is from, as UNTDID 7143 names it. The Combined Nomenclature of the Union has eight digits, of which
 * the first six are those of the customs of the world. All others are of a list for statistics.
 */
export const listOf = (code: string): "CG" | "HS" | "TSP" =>
  /^\d{8}$/u.test(code) ? "TSP" : /^(?!99)\d{4}(?:\d{2})?$/u.test(code) ? "HS" : "CG";

/** The two syntaxes of EN 16931: UBL 2.1 of OASIS, and the Cross Industry Invoice of UN/CEFACT. */
export const Syntax = Schema.Literals(["ubl", "cii"]);
export type Syntax = typeof Syntax.Type;

/** The syntaxes in which there is a file of a document. The variants of Peppol know UBL alone. */
export const syntaxesOf = (description: Pick<Description, "variant"> | null): ReadonlyArray<Syntax> =>
  description === null ? [] : description.variant === null ? Syntax.literals : ["ubl"];

interface Named {
  readonly format: Format | null;
  readonly leitwegId: LeitwegId | null;
  readonly reference: string;
  readonly peppolId: ParticipantId | null;
}

/**
 * Peppol delivers to a participant, and its rules and those of XRechnung want a reference of the buyer. A missing
 * Peppol ID is told at the format, as it has no field until somebody enters one.
 */
const isNamedFor = ({ format, peppolId }: Named): boolean => format !== "peppol" || peppolId !== null;
const isReferencedFor = ({ format, leitwegId, reference }: Named): boolean =>
  (format !== "xrechnung" && format !== "peppol") || leitwegId !== null || reference !== "";

/**
 * What an account receives, and what electronic documents for it name. Without a format of its own, it receives what
 * the operator sends everyone.
 */
export const Receiving = Schema.Struct({
  format: Schema.NullOr(Format),
  /** BT-10 for public buyers in Germany, and BT-49 where they have no Peppol ID. */
  leitwegId: Schema.NullOr(LeitwegId),
  /** BT-10 for all others, which the buyer gives to tell where an invoice goes. */
  reference: OptionalLine,
  /** BT-49, where documents for it are sent through Peppol. */
  peppolId: Schema.NullOr(ParticipantId),
  /** Where it receives them in the national system of the operator's country, such as a codice destinatario in Italy. */
  systemAddress: OptionalLine,
}).check(fitting("format", "peppol_id", isNamedFor), fitting("reference", "buyer_reference", isReferencedFor));
export type Receiving = typeof Receiving.Type;

/** What an account receives before anybody chooses. */
export const receivesAsUsual: Receiving = {
  format: null,
  leitwegId: null,
  reference: "",
  peppolId: null,
  systemAddress: "",
};

/**
 * The categories of value added tax (UNCL 5305) that a line can have here: standard rated, zero rated, exempt, reverse
 * charge, and not subject to the tax.
 */
export const Category = Schema.Literals(["S", "Z", "E", "AE", "O"]);
export type Category = typeof Category.Type;

/** What the operator says of what is not taxed, which only they can know. */
export const Untaxed = Category.pick(["E", "Z", "O"]);
export type Untaxed = typeof Untaxed.Type;

/**
 * What the specifications call the categories. Those of Peppol for Australia, New Zealand and Japan know `G` for an export
 * and `AA` for a lower rate besides. Singapore has its own: `SR`, `ZR` and `ESN33` for what is standard rated, zero rated
 * and exempt, `OS` for what is not subject to the tax, and `NG` for all that a seller without a number for it sells.
 */
export const CategoryCode = Schema.Literals([...Category.literals, "AA", "G", "SR", "ZR", "ESN33", "OS", "NG"]);
export type CategoryCode = typeof CategoryCode.Type;

/** Codes that banks read without spaces and in capitals. */
const bankCode = Code.pipe(
  Schema.decode(
    SchemaTransformation.transform<string, string>({
      decode: (text) => String.toUpperCase(String.replace(/\s+/gu, "")(text)),
      encode: (text) => text,
    }),
  ),
);

/** The number of a bank account, such as an IBAN. */
export const BankAccount = bankCode.check(Schema.isMaxLength(34));

/** The code of a bank, which SWIFT gives it. */
export const Bic = bankCode.check(Schema.isPattern(/^(?:[A-Z0-9]{8}(?:[A-Z0-9]{3})?)?$/u, expects("bic")));

/** Whether an account number is an IBAN, with right check digits. */
export const isIban = (account: string): boolean =>
  /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/u.test(account) &&
  leavesOne(`${String.slice(4)(account)}${String.slice(0, 4)(account)}`);

/** BG-5 and BG-8. */
export const PostalAddress = Schema.Struct({
  /** BT-35, BT-36 and BT-162. */
  lines: Schema.Array(Schema.String),
  /** BT-37. */
  city: Schema.String,
  /** BT-38. */
  postcode: Schema.String,
  /** BT-39. */
  subdivision: Schema.String,
  /** BT-40. */
  country: CountryCode,
});
export type PostalAddress = typeof PostalAddress.Type;

/** An address as the standard divides it, which has room for three lines. */
export const postalOf = ({ area, country, district, lines, locality, postcode }: Address): PostalAddress => ({
  lines: Array.take(Array.filter([...lines, district], String.isNonEmpty), 3),
  city: locality,
  postcode,
  subdivision: area,
  country,
});

/** BT-34 and BT-49: where a party receives documents, by a scheme of the list of the EAS. */
export const Endpoint = Schema.Struct({ scheme: Schema.String, value: Schema.String });
export type Endpoint = typeof Endpoint.Type;

/** BG-4. Texts that are not known are empty. */
export const Seller = Schema.Struct({
  /** BT-27. */
  name: Schema.String,
  /** BT-30. */
  registration: Schema.String,
  /** BT-31. */
  vatId: Schema.String,
  /** BT-32. */
  taxNumber: Schema.String,
  /** BG-5, which is not known without the country. */
  address: Schema.NullOr(PostalAddress),
  /** BG-6: BT-41, BT-42 and BT-43. */
  contact: Schema.Struct({ name: Schema.String, phone: Schema.String, email: Schema.String }),
  /** BT-34. */
  endpoint: Schema.NullOr(Endpoint),
});
export type Seller = typeof Seller.Type;

/** BG-7. */
export const Buyer = Schema.Struct({
  /** BT-44. */
  name: Schema.String,
  /** BT-48. */
  vatId: Schema.String,
  /** BG-8. */
  address: Schema.NullOr(PostalAddress),
  /** BT-49. */
  endpoint: Schema.NullOr(Endpoint),
});
export type Buyer = typeof Buyer.Type;

/**
 * BT-81, from UNCL 4461: a credit transfer, a SEPA credit transfer, an online payment service, or none that is
 * defined, as for what a credit note gives back.
 */
export const Means = Schema.Literals(["1", "30", "58", "68"]);
export type Means = typeof Means.Type;

/** BG-17 with BT-84, BT-86 and BT-85: an account, the code of its bank if it is known, and whose it is. */
export const BankDetails = Schema.Struct({ id: Schema.String, bic: Schema.String, name: Schema.String });
export type BankDetails = typeof BankDetails.Type;

/** BG-16. */
export const Payment = Schema.Struct({
  means: Means,
  /** BT-83, by which the payment is matched with the document. */
  reference: Schema.String,
  /** For a credit transfer. */
  account: Schema.NullOr(BankDetails),
});
export type Payment = typeof Payment.Type;

/** BG-25. Each line is one of something; what is taken off is minus one of it, as no price is below zero. */
export const Line = Schema.Struct({
  /** BT-153. */
  name: Schema.String,
  /** BT-158, the code of what it is in a list of goods and services. Empty if it has none. */
  code: Schema.String,
  /** BT-129, of the unit C62, which counts pieces. */
  quantity: Schema.Literals([1, -1]),
  /** BT-131, and the price BT-146 without its sign. */
  net: Amount.Amount,
  /** BT-151 and BT-152. */
  category: CategoryCode,
  rate: Rate.Rate,
  /** BG-32: what else is known of it, by the names BT-160 and with the values BT-161. */
  attributes: Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })),
  /** BG-26: the first and the last day that a line pays for. */
  period: Schema.NullOr(Schema.Struct({ start: CalendarDate.CalendarDate, end: CalendarDate.CalendarDate })),
});
export type Line = typeof Line.Type;

/** BG-23: what is taxed in one category, and the tax. */
export const Subtotal = Schema.Struct({
  category: CategoryCode,
  /** BT-119. */
  rate: Rate.Rate,
  /** BT-116. */
  taxable: Amount.Amount,
  /** BT-117. */
  tax: Amount.Amount,
  /** BT-120 and BT-121, empty where none is needed. */
  reason: Schema.String,
  reasonCode: Schema.String,
});
export type Subtotal = typeof Subtotal.Type;

/** BG-21: a tax beside the one that the categories are of. To the standard it is a charge on the whole document. */
export const Surcharge = Schema.Struct({
  /** BT-104: what it is called. */
  name: Schema.String,
  /** BT-99. */
  amount: Amount.Amount,
  /** BT-100 and BT-101, if the amount is what the rate says of them. */
  share: Schema.NullOr(Schema.Struct({ base: Amount.Amount, rate: Rate.Rate })),
  /** BT-102. No other tax is on it. */
  category: Category.pick(["E", "Z"]),
});
export type Surcharge = typeof Surcharge.Type;

/** What the currency of the country where a tax is owed has of decimals, and how much of it a unit of another one is worth. */
export const Exchange = Schema.Struct({ currency: CurrencyCode, decimals: Schema.Int, rate: Schema.Finite });
export type Exchange = typeof Exchange.Type;

/** BT-3, from UNCL 1001: a commercial invoice, a credit note, a debit note, or an invoice that the buyer writes. */
export const TypeCode = Schema.Literals(["380", "381", "383", "389"]);
export type TypeCode = typeof TypeCode.Type;

const typeCodes: Readonly<Record<Exclude<DocumentKind, "proforma">, TypeCode>> = {
  invoice: "380",
  credit_note: "381",
  debit_note: "383",
  self_billing: "389",
};

export const Description = Schema.Struct({
  /** The ID of the record that it is about, which Singapore wants to read as BT-SG-003. */
  id: Schema.String,
  format: Format,
  /** The variant of Peppol that it follows, if the countries of both sides have one. */
  variant: Schema.NullOr(Variant),
  type: TypeCode,
  /** BT-1. */
  number: Schema.String,
  /** BT-2. */
  issuedOn: CalendarDate.CalendarDate,
  /** BT-9. */
  dueOn: Schema.NullOr(CalendarDate.CalendarDate),
  /** BT-5. Amounts are in its minor unit, of which there are at most a hundred. */
  currency: CurrencyCode,
  decimals: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2 })),
  /** BT-6: how the taxes are told in the currency of the country, where a variant wants that. */
  exchange: Schema.NullOr(Exchange),
  /** BT-10. */
  buyerReference: Schema.String,
  /** BT-13. */
  purchaseOrder: Schema.String,
  /** BT-22. */
  note: Schema.String,
  /** BG-3: the invoice that a credit note or a debit note corrects. */
  preceding: Schema.NullOr(Schema.Struct({ number: Schema.String, issuedOn: CalendarDate.CalendarDate })),
  seller: Seller,
  buyer: Buyer,
  payment: Schema.NullOr(Payment),
  lines: Schema.Array(Line).check(Schema.isMinLength(1)),
  charges: Schema.Array(Surcharge),
  subtotals: Schema.Array(Subtotal),
  /** BT-113. */
  paid: Amount.Amount,
});
export type Description = typeof Description.Type;

/** BT-106. */
export const netOf = ({ lines }: Pick<Description, "lines">): Amount.Amount =>
  Amount.sumAll(Array.map(lines, Struct.get("net")));

/** BT-108. */
export const chargesOf = ({ charges }: Pick<Description, "charges">): Amount.Amount =>
  Amount.sumAll(Array.map(charges, Struct.get("amount")));

/** BT-109. */
export const untaxedOf = (description: Pick<Description, "charges" | "lines">): Amount.Amount =>
  Amount.sum(netOf(description), chargesOf(description));

/** BT-110. */
export const taxOf = ({ subtotals }: Pick<Description, "subtotals">): Amount.Amount =>
  Amount.sumAll(Array.map(subtotals, Struct.get("tax")));

/** BT-112. */
export const grossOf = (description: Pick<Description, "charges" | "lines" | "subtotals">): Amount.Amount =>
  Amount.sum(untaxedOf(description), taxOf(description));

/** BT-115. */
export const dueOf = (description: Pick<Description, "charges" | "lines" | "paid" | "subtotals">): Amount.Amount =>
  Amount.subtract(grossOf(description), description.paid);

/** The operator, as the settings name them. */
export interface SellerSource {
  readonly name: string;
  readonly taxId: string;
  readonly registration: string;
  readonly address: PostalAddress | null;
  readonly contact: Seller["contact"];
  readonly peppolId: ParticipantId | null;
}

/** Whoever pays, with what their account says about electronic invoices. */
export interface BuyerSource {
  readonly name: string;
  readonly taxId: string;
  readonly address: PostalAddress | null;
  readonly email: string;
  readonly peppolId: ParticipantId | null;
  readonly leitwegId: LeitwegId | null;
  readonly reference: string;
}

/** Everything that a description is made from, in the language of the document. */
export interface Source {
  readonly id: string;
  readonly format: Format;
  readonly kind: Exclude<DocumentKind, "proforma">;
  readonly number: string;
  readonly issuedOn: CalendarDate.CalendarDate;
  readonly dueOn: CalendarDate.CalendarDate | null;
  readonly currency: { readonly code: CurrencyCode; readonly decimals: number };
  readonly exchange: Exchange | null;
  readonly note: string;
  /** The number of the customer's own order. */
  readonly purchaseOrder: string;
  readonly preceding: Description["preceding"];
  readonly seller: SellerSource;
  readonly buyer: BuyerSource;
  /** How the customer pays by the way that they chose, if they did, and the account of the operator for transfers. */
  readonly payment: { readonly means: Modules.Means | null; readonly account: BankDetails | null };
  readonly policy: Tax.Policy;
  /** What a tax is called in the language of the document, such as the words for a reverse charge. */
  readonly translate: (name: Translated) => string;
  readonly untaxed: { readonly category: Untaxed | null; readonly reason: string };
  readonly lines: ReadonlyArray<{
    readonly description: string;
    readonly amount: Amount.Amount;
    readonly taxable: boolean;
    readonly taxClassId: TaxClassId | null;
    readonly code: string;
    readonly attributes: Line["attributes"];
    /** The days that a line pays for, up to the end, which is not among them. */
    readonly period: { readonly start: CalendarDate.CalendarDate; readonly end: CalendarDate.CalendarDate } | null;
  }>;
  readonly totals: Tax.Totals;
  readonly paid: Amount.Amount;
}

/** Peppol knows no addresses of email, which the list of the EAS has for everyone else. */
const mailbox = (format: Format, address: string): Endpoint | null =>
  format === "xrechnung" && address !== "" ? { scheme: "EM", value: address } : null;

/**
 * How the customer pays: by transfer to the account of the operator if that is their way or they have none, through
 * the service that they chose, or in a way that the standard has no word for.
 */
const paymentOf = (
  { account, means }: Source["payment"],
  currency: CurrencyCode,
  reference: string,
): Payment | null => {
  // Whoever pays through a provider, by card, by their account there or by a debit, pays on its pages.
  if (means !== null && means !== "transfer") return { means: "68", reference, account: null };
  return account === null
    ? null
    : { means: currency === "EUR" && isIban(account.id) ? "58" : "30", reference, account };
};

/** Where the operator receives documents, if they do. */
const sellerEndpoint = (format: Format, { contact, peppolId }: SellerSource): Endpoint | null =>
  peppolId ?? mailbox(format, contact.email);

/** A Leitweg-ID is where a public buyer in Germany receives, but through Peppol only if it is their participant ID. */
const buyerEndpoint = (format: Format, { email, leitwegId, peppolId }: BuyerSource): Endpoint | null =>
  peppolId ??
  (format === "peppol" ? null : leitwegId === null ? mailbox(format, email) : { scheme: "0204", value: leitwegId });

/** BR-CO-17: the tax of a category may differ from its rate by less than one unit of the currency. */
const agrees =
  (decimals: number) =>
  ({ rate, tax, taxable }: Subtotal): boolean =>
    rate === 0
      ? tax === 0
      : Math.abs(Rate.of(Amount.Amount.make(Math.abs(taxable)), rate) - Math.abs(tax)) < 10 ** decimals;

/** What stands for the rate in Japan: the tax lies between the two whole units of the currency around it, or is the one that it meets. */
const agreesInJapan =
  (decimals: number) =>
  ({ rate, tax, taxable }: Subtotal): boolean => {
    const unit = 10 ** decimals;
    const exact = (taxable * rate) / (Rate.whole * unit);
    return tax >= Math.floor(exact) * unit && tax <= Math.ceil(exact) * unit;
  };

const has = (description: Description, category: CategoryCode): boolean =>
  Array.some(description.subtotals, (subtotal) => subtotal.category === category);

const isKnown = (address: PostalAddress | null): boolean =>
  address !== null && address.city !== "" && address.postcode !== "";

/** Whether an address has all that Singapore wants to read of it. */
const isReached = (address: PostalAddress | null): boolean =>
  address !== null && address.postcode !== "" && Array.some(address.lines, String.isNonEmpty);

const isWithoutTaxId = ({ taxNumber, vatId }: Seller): boolean => vatId === "" && taxNumber === "";

/** The schemes of Peppol by which companies of some countries are known there as they are in the register at home. */
const registers: Readonly<Record<string, string>> = { AU: "0151", NZ: "0088" };
const isRegistered = ({ address, endpoint }: Pick<Buyer, "address" | "endpoint">): boolean =>
  address !== null && endpoint !== null && registers[address.country] === endpoint.scheme;

/** What the rules want to know of the operator, by the name that it has among their settings. */
export const SellerFact = Schema.Literals([
  "companyAddress",
  "companyTaxId",
  "invoiceContact",
  "companyPhone",
  "companyEmail",
  "bankAccount",
  "peppolId",
  "untaxedCategory",
]);
export type SellerFact = typeof SellerFact.Type;

/** A rule that only the operator can break, and what is missing then. */
interface OfSeller {
  readonly rule: Rule;
  readonly fact: SellerFact;
  readonly lacks: (seller: Seller) => boolean;
}
const asRule = ({ lacks, rule }: OfSeller) => [rule, ({ seller }: Description) => lacks(seller)] as const;

/** Those of EN 16931. */
const standardOfSeller: ReadonlyArray<OfSeller> = [
  // BR-08, BR-09.
  { rule: "einvoice_seller_address", fact: "companyAddress", lacks: ({ address }) => address === null },
  // BR-CO-26.
  {
    rule: "einvoice_seller_identity",
    fact: "companyTaxId",
    lacks: ({ registration, vatId }) => vatId === "" && registration === "",
  },
];

// PEPPOL-EN16931-R020, ibr-079.
const participant: OfSeller = {
  rule: "einvoice_seller_peppol",
  fact: "peppolId",
  lacks: ({ endpoint }) => endpoint === null,
};

/** What the specification of each format adds, and what those of the countries want. */
const ofSeller: Readonly<Record<Specification, ReadonlyArray<OfSeller>>> = {
  pdf: [],
  facturx: [],
  xrechnung: [
    // BR-DE-3, BR-DE-4.
    { rule: "einvoice_seller_address", fact: "companyAddress", lacks: ({ address }) => !isKnown(address) },
    // BR-DE-2, BR-DE-5, BR-DE-6, BR-DE-7.
    { rule: "einvoice_seller_contact", fact: "invoiceContact", lacks: ({ contact }) => contact.name === "" },
    { rule: "einvoice_seller_contact", fact: "companyPhone", lacks: ({ contact }) => contact.phone === "" },
    { rule: "einvoice_seller_contact", fact: "companyEmail", lacks: ({ contact }) => contact.email === "" },
  ],
  peppol: [participant],
  aunz: [
    participant,
    // aligned-ibr-001-aunz, aligned-ibr-002-aunz.
    { rule: "einvoice_seller_register", fact: "peppolId", lacks: (seller) => !isRegistered(seller) },
  ],
  jp: [
    participant,
    // aligned-ibr-jp-01, aligned-ibr-jp-04.
    { rule: "einvoice_qualified_number", fact: "companyTaxId", lacks: ({ vatId }) => vatId === "" },
  ],
  sg: [
    participant,
    // BR-112-GST-SG.
    { rule: "einvoice_seller_register", fact: "peppolId", lacks: ({ registration }) => registration === "" },
    // BR-106-GST-SG.
    { rule: "einvoice_seller_address", fact: "companyAddress", lacks: ({ address }) => !isReached(address) },
  ],
};

type Check = readonly [Rule, (description: Description) => boolean];

// BR-O-11, aligned-ibrp-o-11-aunz. The numbers of the seller, which the other rules of the standard want, are left out for it.
const mixed: Check = [
  "einvoice_untaxed_mixed",
  (description) => has(description, "O") && description.subtotals.length > 1,
];

// BR-CO-17, aligned-ibrp-051-aunz, BR-CO-17-GST-SG.
const mismatched: Check = [
  "einvoice_tax_mismatch",
  ({ decimals, subtotals }) => !Array.every(subtotals, agrees(decimals)),
];

/** The rules of EN 16931 that what wsctl knows can break, in the order in which the operator would mend them. */
const standard: ReadonlyArray<Check> = [
  mixed,
  ...Array.map(standardOfSeller, asRule),
  // BR-S-02, BR-Z-02, BR-E-02, BR-AE-02.
  [
    "einvoice_seller_tax_id",
    ({ seller, subtotals }) => isWithoutTaxId(seller) && Array.some(subtotals, ({ category }) => category !== "O"),
  ],
  // BR-10, BR-11.
  ["einvoice_buyer_address", ({ buyer }) => buyer.address === null],
  mismatched,
];

// PEPPOL-EN16931-R010, ibr-080.
const received: Check = ["einvoice_buyer_peppol", ({ buyer }) => buyer.endpoint === null];

// PEPPOL-EN16931-R003, aligned-ibrp-003, PEPPOL-EN16931-R003-SG.
const referenced: Check = [
  "einvoice_buyer_reference",
  ({ buyerReference, purchaseOrder }) => buyerReference === "" && purchaseOrder === "",
];

/** Nobody takes a tax who has no number for it, which Singapore has a rule for: BR-105-GST-SG. */
const numbered: Check = [
  "einvoice_seller_tax_id",
  ({ seller, subtotals }) => seller.vatId === "" && Array.some(subtotals, ({ rate }) => rate > 0),
];

/** What the specification of each format adds besides, and what those of the countries want. */
const specifications: Readonly<Record<Specification, ReadonlyArray<Check>>> = {
  pdf: [],
  facturx: [],
  xrechnung: [
    // BR-DE-8, BR-DE-9.
    ["einvoice_buyer_address", ({ buyer }) => !isKnown(buyer.address)],
    // BR-DE-15.
    ["einvoice_buyer_reference", ({ buyerReference }) => buyerReference === ""],
    // BR-DE-1.
    ["einvoice_payment", ({ payment }) => payment === null],
  ],
  peppol: [received, referenced],
  aunz: [
    mixed,
    numbered,
    received,
    // aligned-ibr-004-aunz, aligned-ibr-005-aunz.
    ["einvoice_buyer_register", ({ buyer }) => !isRegistered(buyer)],
    referenced,
    mismatched,
  ],
  jp: [
    received,
    // aligned-ibrp-051-jp.
    ["einvoice_tax_mismatch", ({ decimals, subtotals }) => !Array.every(subtotals, agreesInJapan(decimals))],
  ],
  sg: [
    numbered,
    received,
    // BR-107-GST-SG.
    ["einvoice_buyer_address", ({ buyer }) => !isReached(buyer.address)],
    referenced,
    mismatched,
  ],
};

/** The category of a line by the taxes that are charged on it. Nothing if the operator has not said what untaxed things are. */
export const categoryOf =
  (policy: Tax.Policy, totals: Pick<Tax.Totals, "charges">, untaxed: Untaxed | null) =>
  (what: Tax.Taxable): Category | null => {
    if (!what.taxable) return untaxed;
    if (policy.reverseCharge) return "AE";
    return Tax.areFree(Tax.chargedOn(policy, totals, what)) ? untaxed : "S";
  };

/** What the code of a category depends on besides. */
interface Circumstances {
  /** Whether the rate is below the one that most things have. */
  readonly isReduced: boolean;
  /** Whether the other side is in another country. */
  readonly isAbroad: boolean;
  /** Whether the seller has a number for the tax. */
  readonly isNumbered: boolean;
}

/** What each variant calls a category. Nothing if it has no word for it. */
const codeIn: Readonly<Record<Variant, (category: Category, circumstances: Circumstances) => CategoryCode | null>> = {
  aunz: (category, { isAbroad }) => (category === "AE" ? (isAbroad ? "G" : null) : category),
  jp: (category, { isReduced }) =>
    category === "S" ? (isReduced ? "AA" : "S") : category === "E" || category === "O" ? category : null,
  sg: (category, { isNumbered }) =>
    category === "S" ? "SR" : isNumbered ? ({ Z: "ZR", E: "ESN33", O: "OS", AE: null } as const)[category] : "NG",
};

/** What is charged at a rate. Taxes of the same rate are one for the standard, whatever they are called. */
const taxAt = ({ charges }: Tax.Totals, rate: Rate.Rate): Amount.Amount =>
  Amount.sumAll(
    Array.map(
      Array.filter(charges, (charge) => charge.level === 1 && Tax.rateOf(charge) === rate),
      Struct.get("amount"),
    ),
  );

/** The taxes beside the first ones, which are on what no other tax is on, as a tax is not taxed here. */
const surchargesOf = ({ totals, translate, untaxed }: Source): ReadonlyArray<Surcharge> =>
  Array.filterMap(totals.charges, (charge) => {
    const { amount, base, level, name } = charge;
    const rate = Tax.rateOf(charge);
    return level === 1 || amount === 0
      ? Result.failVoid
      : Result.succeed({
          name: translate(name),
          amount,
          share: Rate.of(base, rate) === amount ? { base, rate } : null,
          category: untaxed.category === "Z" ? "Z" : "E",
        });
  });

const said = (reason: string, reasonCode = "") => ({ reason, reasonCode });

/** What is not taxed for a reason that the operator gives. */
const explained: ReadonlyArray<CategoryCode> = ["E", "ESN33", "NG", "OS"];

/** What is said of a category without tax: the reason in words, and its code in VATEX, which only Europe has. */
const reasonOf = (
  category: CategoryCode,
  { policy, translate, untaxed }: Source,
  charges: ReadonlyArray<Surcharge>,
  isUntaxed: boolean,
): Pick<Subtotal, "reason" | "reasonCode"> => {
  if (category === "AE") return said(translate(policy.tax1.name), "VATEX-EU-AE");
  if (category === "G") return said(translate(policy.tax1.name));
  if (category === "O") return said(untaxed.reason, "VATEX-EU-O");
  if (category === "E" && !isUntaxed) {
    return said(Array.join(Array.dedupe(Array.map(charges, Struct.get("name"))), ", "));
  }
  return said(Array.contains(explained, category) ? untaxed.reason : "");
};

/** A number for the tax, as the standard writes it: with the country that gave it out. Empty if it is none. */
const numberOf = (taxId: string, country: CountryCode | null): string =>
  Option.match(read(taxId, country), { onNone: () => "", onSome: Struct.get("text") });

/** The same as the countries write it among themselves. In Japan it is the one of whoever may write qualified invoices. */
const numberIn: Readonly<Record<Variant, typeof numberOf>> = {
  aunz: (taxId, country) => Option.match(read(taxId, country), { onNone: () => "", onSome: Struct.get("digits") }),
  jp: (taxId) => (/^T\d{13}$/u.test(bare(taxId)) ? bare(taxId) : ""),
  sg: (taxId) => taxId,
};

/** The number in the register of companies of Singapore, which the Peppol ID of every company there has in it. */
const entityOf = (peppolId: ParticipantId | null): string =>
  peppolId?.scheme === "0195" ? String.replace(/^SGUEN/iu, "")(peppolId.value) : "";

const sellerFor = (format: Format, variant: Variant | null, seller: SellerSource, isOutside: boolean): Seller => {
  const country = seller.address?.country ?? null;
  const vatId = (variant === null ? numberOf : numberIn[variant])(seller.taxId, country);
  return {
    name: seller.name,
    registration: variant === "sg" && seller.registration === "" ? entityOf(seller.peppolId) : seller.registration,
    // BR-O-02: what is not subject to the tax names no number for it.
    vatId: isOutside ? "" : vatId,
    taxNumber: variant === null && vatId === "" ? seller.taxId : "",
    address: seller.address,
    contact: seller.contact,
    endpoint: sellerEndpoint(format, seller),
  };
};

/**
 * What is missing of the operator for documents in a format, as far as that can be told before there is one. Nothing
 * is refused for whoever receives the PDF alone.
 */
export const lackingFor = (
  format: Format,
  {
    account,
    seller: source,
    taxes,
    untaxed,
  }: {
    readonly seller: SellerSource;
    readonly account: BankDetails | null;
    /** Whether any tax is charged, and what the operator says of what is not taxed. */
    readonly taxes: boolean;
    readonly untaxed: Untaxed | null;
  },
): ReadonlyArray<SellerFact> => {
  if (format === "pdf") return [];
  // What is written to others in the same country.
  const country = source.address?.country ?? null;
  const variant = variantOf(format, country, country);
  const isOutside = variant === null && !taxes && untaxed === "O";
  const seller = sellerFor(format, variant, source, isOutside);
  return Array.dedupe([
    ...Array.flatMap(
      [...(variant === null ? standardOfSeller : []), ...ofSeller[variant ?? format]],
      ({ fact, lacks }) => (lacks(seller) ? [fact] : []),
    ),
    ...(variant === null && !isOutside && isWithoutTaxId(seller) ? (["companyTaxId"] as const) : []),
    ...(format === "xrechnung" && account === null ? (["bankAccount"] as const) : []),
    ...(!taxes && untaxed === null ? (["untaxedCategory"] as const) : []),
  ]);
};

/** The lines as the specification has them: each without the taxes that its price contains, and with the code of its category. */
const linesOf = (source: Source, variant: Variant | null, sign: 1 | -1): Result.Result<ReadonlyArray<Line>, Rule> => {
  const { buyer, policy, seller, totals, untaxed } = source;
  const categorized = categoryOf(policy, totals, untaxed.category);
  return Result.all(
    Array.zipWith(source.lines, Tax.chargesByLine(policy, source.lines, totals), (line, taxes) =>
      Result.gen(function* () {
        const { amount, attributes, code, description, period } = line;
        const { rate } = Tax.chargedOn(policy, totals, line).tax1;
        const category = yield* Result.fromNullishOr(categorized(line), (): Rule => "einvoice_untaxed_category");
        const named =
          variant === null
            ? category
            : codeIn[variant](category, {
                isReduced: rate < policy.tax1.rate,
                isAbroad: seller.address?.country !== buyer.address?.country,
                isNumbered: seller.taxId !== "",
              });
        const left = policy.inclusive
          ? Amount.subtract(amount, Amount.sumAll(Array.map(taxes, Struct.get("amount"))))
          : amount;
        const net = Amount.times(left, sign);
        return {
          name: description,
          code,
          attributes,
          quantity: net < 0 ? -1 : 1,
          net,
          category: yield* Result.fromNullishOr(named, (): Rule => "einvoice_untaxed_variant"),
          rate,
          period:
            period === null || period.end <= period.start
              ? null
              : { ...period, end: CalendarDate.addDays(period.end, -1) },
        } satisfies Line;
      }),
    ),
  );
};

const breaks = (rule: Rule) => Result.fail(rule);

/**
 * Describes a document as EN 16931 or the variant of a country does, or tells the first rule that it would break. Each
 * line is in the category of the tax that wsctl charged on it, and what is not taxed in the one that the operator named.
 */
export const describe = (source: Source): Result.Result<Description, Rule> =>
  Result.gen(function* () {
    const { currency, format, kind, totals } = source;
    if (currency.decimals > 2) return yield* breaks("einvoice_currency");
    const variant = variantOf(format, source.seller.address?.country ?? null, source.buyer.address?.country ?? null);
    // Japan has no credit notes, but invoices on which everything counts less.
    const isLess = variant === "jp" && kind === "credit_note";
    const sign = isLess ? -1 : 1;
    const charges = surchargesOf(source);
    if (variant !== null && Array.isReadonlyArrayNonEmpty(charges)) return yield* breaks("einvoice_second_tax");
    const lines = yield* linesOf(source, variant, sign);
    const parts = [
      ...Array.map(lines, ({ category, net, rate }) => ({ category, rate, amount: net })),
      ...Array.map(charges, ({ amount, category }) => ({ category, rate: Rate.zero, amount })),
    ];
    const isAlike = (one: (typeof parts)[number], other: (typeof parts)[number]) =>
      one.category === other.category && one.rate === other.rate;
    const subtotals = Array.map(Array.dedupeWith(parts, isAlike), (part): Subtotal => ({
      category: part.category,
      rate: part.rate,
      taxable: Amount.sumAll(
        Array.map(
          Array.filter(parts, (other) => isAlike(part, other)),
          Struct.get("amount"),
        ),
      ),
      tax: part.rate === 0 ? Amount.zero : Amount.times(taxAt(totals, part.rate), sign),
      ...reasonOf(
        part.category,
        source,
        charges,
        Array.some(lines, ({ category }) => category === part.category),
      ),
    }));
    const isOutside = variant === null && Array.some(lines, ({ category }) => category === "O");
    const isNumberless = isOutside || Array.some(lines, ({ category }) => category === "NG");
    const description: Description = {
      id: source.id,
      format,
      variant,
      type: variant === "jp" ? "380" : typeCodes[kind],
      number: source.number,
      issuedOn: source.issuedOn,
      dueOn: source.dueOn,
      currency: currency.code,
      decimals: currency.decimals,
      exchange: source.exchange,
      buyerReference: source.buyer.leitwegId ?? source.buyer.reference,
      purchaseOrder: source.purchaseOrder,
      note: source.note,
      preceding: source.preceding,
      seller: sellerFor(format, variant, source.seller, isOutside),
      buyer: {
        name: source.buyer.name,
        vatId: isNumberless
          ? ""
          : (variant === null ? numberOf : numberIn[variant])(
              source.buyer.taxId,
              source.buyer.address?.country ?? null,
            ),
        address: source.buyer.address,
        endpoint: buyerEndpoint(format, source.buyer),
      },
      // What a credit note gives back goes to the account of the customer, or back the way that it came.
      payment:
        kind === "credit_note"
          ? { means: "1", reference: "", account: null }
          : paymentOf(source.payment, currency.code, source.number),
      lines,
      charges,
      subtotals,
      paid: Amount.times(source.paid, sign),
    };
    const specification = variant ?? format;
    const checks = [
      ...(variant === null ? standard : []),
      ...Array.map(ofSeller[specification], asRule),
      ...specifications[specification],
    ];
    const broken = Array.findFirst(checks, ([, isBroken]) => isBroken(description));
    return Option.isSome(broken) ? yield* breaks(broken.value[0]) : description;
  });

/** What stands in the way of documents in a format, and how many customers receive it. */
export const FormatState = Schema.Struct({
  format: Format,
  /** How many accounts that are not closed receive it, by their own choice or as the usual format. */
  customers: Schema.Int,
  /** The rules that say too little for it. Without an access point nothing is sent through Peppol. */
  lacking: Schema.Array(Schema.Literals([...SellerFact.literals, "accessPoint"])),
});
export type FormatState = typeof FormatState.Type;
