/**
 * The form of RO e-Factura: UBL 2.1 with the rules of CIUS-RO 1.0.1. An invoice and a debit note are an `Invoice` of the type
 * 380, as the law has no type for the latter, and a credit note is a `CreditNote`, whose amounts have no sign.
 *
 * @see https://mfinante.gov.ro/ro/web/efactura/informatii-tehnice
 */
import { Failure, type InvoiceSystem, Money, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Equal, Match, Option, pipe, String, Struct } from "effect";

import { cuiIn, type Identity, isRegistered } from "./Numbers.ts";
import { countyOf, sectorOf } from "./Places.ts";

const { Amount, Rate } = Money;
type Document = InvoiceSystem.Document;
type Line = Document["lines"][number];
type Element = ReturnType<typeof Xml.element>;

const specification = "urn:cen.eu:en16931:2017#compliant#urn:efactura.mfinante.ro:CIUS-RO:1.0.1";

const cbc = (name: string, text: string, attributes: Readonly<Record<string, string>> = {}): Element => ({
  name: `cbc:${name}`,
  attributes,
  children: [text],
});
const cac = (name: string, ...children: ReadonlyArray<Element>): Element => Xml.element(`cac:${name}`, ...children);

/** What XML has no room for, and what would break a line. */
const forbidden = /[\p{Cc}\p{Cs}\p{Noncharacter_Code_Point}\s]+/gu;

/** A text of one line, in parts of the length that the rules allow. An empty one has none. */
const partsOf = (value: string, longest: number): ReadonlyArray<string> =>
  pipe(
    value,
    String.replace(forbidden, " "),
    String.trim,
    Array.fromIterable,
    Array.chunksOf(longest),
    Array.map((part) => pipe(Array.join(part, ""), String.trim)),
    Array.filter(String.isNonEmpty),
  );

/** An element with a text that is cut to the length that the rules allow, or none for an empty one, which they forbid. */
const text = (name: string, value: string, longest: number): ReadonlyArray<Element> =>
  Array.map(Array.take(partsOf(value, longest), 1), (part) => cbc(name, part));

/** An element with something that is of no use once it is cut. */
const whole = (name: string, value: string, longest: number): ReadonlyArray<Element> =>
  pipe(partsOf(value, longest), (parts) => (parts.length === 1 ? text(name, value, longest) : []));

/** An element around others, or none if there are none. */
const around = (name: string, children: ReadonlyArray<Element>): ReadonlyArray<Element> =>
  Array.isReadonlyArrayNonEmpty(children) ? [cac(name, ...children)] : [];

const vat = cac("TaxScheme", cbc("ID", "VAT"));

/** What decides how the form is filled in, apart from the document. */
export interface Circumstances {
  readonly identity: Exclude<Identity, { readonly _tag: "Stranger" | "Unnumbered" }>;
  /** The invoice that a note corrects, if ANAF has it. */
  readonly original: Document | null;
}

/** Whose address it is, and what whoever reads that it is not enough can do about it. */
const sides = {
  seller: { name: "the company", remedy: "Complete it under Company details in the settings" },
  buyer: { name: "the buyer", remedy: "Have the customer complete it" },
} as const;

/** An invoice that was issued does not change any more, and a note ends with what it corrects. */
const remade = (kind: Document["kind"]): string =>
  kind === "invoice" ? " Then take this invoice back with a credit note, and issue another one." : "";

const addressed = Effect.fnUntraced(function* (
  address: Document["buyer"]["address"],
  side: keyof typeof sides,
  kind: Document["kind"],
) {
  const { name, remedy } = sides[side];
  const lacks = (what: string) =>
    Failure.refused(`RO e-Factura wants ${what} in the address of ${name}. ${remedy}.${remade(kind)}`);
  if (address.lines === undefined) return yield* lacks("the street and the town");
  const { country, lines, locality, postcode } = address;
  const isHere = country === "RO";
  const county = isHere ? Option.getOrNull(countyOf(address)) : address.area;
  if (county === null) return yield* lacks("the county or a postcode of six digits");
  const isCapital = isHere && county === "B";
  const city = isCapital
    ? Option.match(sectorOf(address), { onNone: () => "", onSome: (sector) => `SECTOR${sector}` })
    : locality;
  if (isCapital && city === "")
    return yield* lacks("the sector of Bucharest, such as Sector 3, or a postcode of six digits");
  const [street = "", second = "", third = ""] = lines;
  const first = text("StreetName", street, 150);
  const town = text("CityName", city, 50);
  if (!Array.isReadonlyArrayNonEmpty(first)) return yield* lacks("the street");
  if (!Array.isReadonlyArrayNonEmpty(town)) return yield* lacks("the town");
  return cac(
    "PostalAddress",
    ...first,
    ...text("AdditionalStreetName", second, 100),
    ...town,
    ...text("PostalZone", postcode, 20),
    ...(isHere ? [cbc("CountrySubentity", `RO-${county}`)] : text("CountrySubentity", county, 50)),
    ...around("AddressLine", text("Line", third, 100)),
    cac("Country", cbc("IdentificationCode", country)),
  );
});

/** The kinds of taxes under which something was sold, with what the file says of each. */
interface Group {
  readonly category: Line["category"];
  readonly rate: Money.Rate.Rate;
}

const groupOf = ({ category, taxes: [tax] }: Line): Group => ({
  category,
  rate: category === "S" && tax !== undefined ? tax.rate : Rate.zero,
});

/** What is not subject to the tax has no rate. */
const categorized = (name: string, { category, rate }: Group, ...reason: ReadonlyArray<Element>) =>
  cac(name, cbc("ID", category), ...(category === "O" ? [] : [cbc("Percent", Rate.format(rate))]), ...reason, vat);

const taxOf = ({ taxes }: Line) => Amount.sumAll(Array.map(taxes, Struct.get("amount")));

/** Fills in the form for a document. */
export const fill = Effect.fnUntraced(function* (document: Document, { identity, original }: Circumstances) {
  const { account, buyer, corrects, currency, dueOn, kind, lines, means, number, paid, reason, seller } = document;
  const isCredit = kind === "credit_note";
  if (currency.decimals > 2)
    return yield* Failure.refused(
      `RO e-Factura takes amounts with two decimals, and those in ${currency.code} have ${currency.decimals}.`,
    );
  if (Array.some(lines, ({ taxes }) => taxes.length > 1))
    return yield* Failure.refused("RO e-Factura takes one tax on each line, and this document has two.");
  // Which rates there are changes with the law, so no list of them stands here. One with parts of a percent is of another tax.
  const foreign = Array.findFirst(
    Array.flatMap(lines, ({ taxes }) => taxes),
    ({ rate }) => rate % Rate.Rate.make(1000) !== 0,
  );
  if (Option.isSome(foreign))
    return yield* Failure.refused(
      `RO e-Factura takes the VAT of Romania, and a rate of ${Rate.format(foreign.value.rate)} % is none of it. Correct the taxes in the settings.${remade(kind)}`,
    );

  const groups = Array.dedupe(Array.map(lines, groupOf));
  const has = (category: Line["category"]) => Array.some(groups, (group) => group.category === category);
  const isOutside = has("O");
  if (isOutside && (isRegistered(seller.taxId) || groups.length > 1))
    return yield* Failure.refused(
      `RO e-Factura takes what is not subject to VAT only from companies that are not registered for it, and nothing else beside it. Choose another reason for no tax in the settings of e-invoices.${remade(kind)}`,
    );
  const exemption = text("TaxExemptionReason", reason, 100);
  if (has("E") && !Array.isReadonlyArrayNonEmpty(exemption))
    return yield* Failure.refused(
      `RO e-Factura wants to know by which law something is exempt from the tax. Enter it as the reason for no tax in the settings of e-invoices.${remade(kind)}`,
    );

  const money = (
    name: string,
    amount: Money.Amount.Amount,
    decimals = currency.decimals,
    code: string = currency.code,
  ) => cbc(name, Amount.format(amount, decimals), { currencyID: code });
  const net = Amount.sumAll(Array.map(lines, Struct.get("net")));
  const tax = Amount.sumAll(Array.map(lines, taxOf));
  const gross = Amount.sum(net, tax);
  const due = Amount.subtract(gross, paid);

  // A note is converted with the rate of its invoice, as it changes what was declared with that.
  const isForeign = currency.code !== "RON";
  const exchange = BigInt(Math.round((original ?? document).exchange.rate * 1_000_000));
  const inLei = Amount.quotient(BigInt(tax) * exchange, 10n ** BigInt(4 + currency.decimals));

  const reasonFor = (category: Line["category"]) =>
    Match.value(category).pipe(
      Match.when("E", () => exemption),
      Match.when("AE", () => [
        cbc("TaxExemptionReasonCode", "VATEX-EU-AE"),
        cbc("TaxExemptionReason", "Taxare inversă"),
      ]),
      Match.when("O", () => [cbc("TaxExemptionReasonCode", "VATEX-EU-O"), ...exemption]),
      Match.whenOr("S", "Z", () => []),
      Match.exhaustive,
    );

  const own = cuiIn(seller.taxId);
  const supplier = cac(
    "Party",
    yield* addressed(seller.address, "seller", kind),
    // Who is not registered for VAT has a number for the other taxes.
    ...(isRegistered(seller.taxId)
      ? [cac("PartyTaxScheme", cbc("CompanyID", `RO${own}`), vat)]
      : [cac("PartyTaxScheme", cbc("CompanyID", own), cac("TaxScheme", cbc("ID", "FC")))]),
    cac(
      "PartyLegalEntity",
      ...text("RegistrationName", seller.name, 200),
      cbc("CompanyID", own),
      ...text("CompanyLegalForm", seller.registration, 1000),
    ),
    ...around("Contact", [...whole("Telephone", seller.phone, 100), ...whole("ElectronicMail", seller.email, 100)]),
  );
  const customer = cac(
    "Party",
    yield* addressed(buyer.address, "buyer", kind),
    ...(identity._tag === "Company" && identity.isRegistered && !isOutside
      ? [cac("PartyTaxScheme", cbc("CompanyID", `RO${identity.cui}`), vat)]
      : []),
    cac(
      "PartyLegalEntity",
      ...text("RegistrationName", buyer.name, 200),
      cbc("CompanyID", identity._tag === "Company" ? identity.cui : identity.code),
    ),
  );

  const payment =
    isCredit || due <= 0 || means === null || (means === "transfer" && account === null)
      ? []
      : [
          cac(
            "PaymentMeans",
            // A credit transfer, or a service for payments online.
            cbc("PaymentMeansCode", means === "transfer" ? "30" : "68"),
            ...whole("PaymentID", number, 140),
            ...(account === null || means !== "transfer"
              ? []
              : [
                  cac(
                    "PayeeFinancialAccount",
                    cbc("ID", account.id),
                    ...text("Name", account.name, 200),
                    ...around("FinancialInstitutionBranch", text("ID", account.bic, 50)),
                  ),
                ]),
          ),
        ];

  const root = isCredit ? "CreditNote" : "Invoice";
  const form: Element = {
    name: root,
    attributes: {
      xmlns: `urn:oasis:names:specification:ubl:schema:xsd:${root}-2`,
      "xmlns:cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
      "xmlns:cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
    },
    children: [
      cbc("CustomizationID", specification),
      ...text("ID", number, 200),
      cbc("IssueDate", document.issuedOn),
      ...(isCredit || dueOn === null ? [] : [cbc("DueDate", dueOn)]),
      cbc(`${root}TypeCode`, isCredit ? "381" : "380"),
      ...Array.map(Array.take(partsOf(document.note, 300), 20), (part) => cbc("Note", part)),
      cbc("DocumentCurrencyCode", currency.code),
      ...(isForeign ? [cbc("TaxCurrencyCode", "RON")] : []),
      ...text("BuyerReference", document.reference, 200),
      ...around("OrderReference", text("ID", document.purchaseOrder, 200)),
      ...(corrects === null
        ? []
        : [
            cac(
              "BillingReference",
              cac("InvoiceDocumentReference", ...text("ID", corrects.number, 200), cbc("IssueDate", corrects.issuedOn)),
            ),
          ]),
      cac("AccountingSupplierParty", supplier),
      cac("AccountingCustomerParty", customer),
      ...payment,
      // What is due needs a day or a word on it.
      ...(due > 0 && (isCredit || dueOn === null)
        ? [
            cac(
              "PaymentTerms",
              cbc("Note", isCredit ? "Notă de creditare, fără termen de plată" : "Fără termen de plată"),
            ),
          ]
        : []),
      cac(
        "TaxTotal",
        money("TaxAmount", tax),
        ...Array.map(groups, (group) => {
          const there = Array.filter(lines, (line) => Equal.equals(groupOf(line), group));
          return cac(
            "TaxSubtotal",
            money("TaxableAmount", Amount.sumAll(Array.map(there, Struct.get("net")))),
            money("TaxAmount", Amount.sumAll(Array.map(there, taxOf))),
            categorized("TaxCategory", group, ...reasonFor(group.category)),
          );
        }),
      ),
      ...(isForeign ? [cac("TaxTotal", money("TaxAmount", inLei, 2, "RON"))] : []),
      cac(
        "LegalMonetaryTotal",
        money("LineExtensionAmount", net),
        money("TaxExclusiveAmount", net),
        money("TaxInclusiveAmount", gross),
        ...(paid === 0 ? [] : [money("PrepaidAmount", paid)]),
        money("PayableAmount", due),
      ),
      ...Array.map(lines, (line, at) =>
        cac(
          `${root}Line`,
          cbc("ID", `${at + 1}`),
          // A price is never below zero, so of what is taken off there is less than nothing.
          cbc(isCredit ? "CreditedQuantity" : "InvoicedQuantity", line.net < 0 ? "-1" : "1", { unitCode: "C62" }),
          money("LineExtensionAmount", line.net),
          ...(line.period === null
            ? []
            : [cac("InvoicePeriod", cbc("StartDate", line.period.start), cbc("EndDate", line.period.end))]),
          cac(
            "Item",
            ...(partsOf(line.description, 100).length > 1 ? text("Description", line.description, 200) : []),
            ...text("Name", line.description, 100),
            // The codes for what the state buys are the only ones that RO e-Factura asks for.
            ...(/^\d{8}-\d$/u.test(line.code)
              ? [cac("CommodityClassification", cbc("ItemClassificationCode", line.code, { listID: "STI" }))]
              : around("SellersItemIdentification", text("ID", line.code, 200))),
            categorized("ClassifiedTaxCategory", groupOf(line)),
          ),
          cac("Price", money("PriceAmount", Amount.max(line.net, Amount.negate(line.net)))),
        ),
      ),
    ],
  };
  // Every sign that XML does not take was taken out of the texts.
  return yield* Effect.orDie(Xml.write(form));
});
