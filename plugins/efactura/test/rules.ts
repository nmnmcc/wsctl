/**
 * The rules of CIUS-RO 1.0.9, as the ministry of finance publishes them in Schematron, for all that wsctl writes. What it
 * never writes, such as a tax representative or a place of delivery, has none here.
 *
 * @see https://mfinante.gov.ro/ro/web/efactura/informatii-tehnice
 */
import { Array, Option, pipe, Record, Result, String } from "effect";
import { Xml } from "effect/encoding";

/** The list of the published rules, and not that of the plugin. */
export const counties = String.split(" ")(
  "AB AG AR B BC BH BN BR BT BV BZ CJ CL CS CT CV DB DJ GJ GL GR HD HR IF IL IS MH MM MS NT OT PH SB SJ SM SV TL TM TR VL VN VS",
);

/** What stands at a path from the root. */
const at = (root: Xml.Element, path: string): ReadonlyArray<string> =>
  pipe(
    String.split("/")(path),
    Array.reduce(Array.of(root), (found: ReadonlyArray<Xml.Element>, name) =>
      Array.flatMap(found, Xml.children(`{*}${name}`)),
    ),
    Array.map((one) => String.trim(Xml.text(one))),
  );

const everyElement = (element: Xml.Element): ReadonlyArray<Xml.Element> => [
  element,
  ...Array.flatMap(element.children, (child) => (typeof child === "string" ? [] : everyElement(child))),
];

const seller = "AccountingSupplierParty/Party";
const buyer = "AccountingCustomerParty/Party";

/** How long a text may be, by its path. */
const longest: Readonly<Record<string, readonly [longest: number, ...paths: ReadonlyArray<string>]>> = {
  "BR-RO-L020": [20, `${seller}/PostalAddress/PostalZone`, `${buyer}/PostalAddress/PostalZone`],
  "BR-RO-L050": [50, `${seller}/PostalAddress/CityName`, `${buyer}/PostalAddress/CityName`],
  "BR-RO-L100": [
    100,
    `${seller}/PostalAddress/AdditionalStreetName`,
    `${seller}/PostalAddress/AddressLine/Line`,
    `${seller}/Contact/Telephone`,
    `${seller}/Contact/ElectronicMail`,
    `${buyer}/PostalAddress/AdditionalStreetName`,
    `${buyer}/PostalAddress/AddressLine/Line`,
    "InvoiceLine/Item/Name",
    "CreditNoteLine/Item/Name",
    "TaxTotal/TaxSubtotal/TaxCategory/TaxExemptionReason",
  ],
  "BR-RO-L140": [140, "PaymentMeans/PaymentID"],
  "BR-RO-L150": [150, `${seller}/PostalAddress/StreetName`, `${buyer}/PostalAddress/StreetName`],
  "BR-RO-L200": [
    200,
    "ID",
    "BuyerReference",
    "OrderReference/ID",
    "BillingReference/InvoiceDocumentReference/ID",
    `${seller}/PartyLegalEntity/RegistrationName`,
    `${buyer}/PartyLegalEntity/RegistrationName`,
    "PaymentMeans/PayeeFinancialAccount/Name",
    "InvoiceLine/Item/Description",
    "CreditNoteLine/Item/Description",
  ],
  "BR-RO-L300": [300, "Note", "PaymentTerms/Note"],
  "BR-RO-L1000": [1000, `${seller}/PartyLegalEntity/CompanyLegalForm`],
};

const isDate = (text: string): boolean => /^\d{4}-\d\d-\d\d$/u.test(text);

/** The rules that a file breaks, by their names. */
export const broken = (content: string): ReadonlyArray<string> => {
  const root = Result.getOrThrow(Xml.parse(content, { namespaces: "strict" }));
  const all = (path: string) => at(root, path);
  const one = (path: string) => Option.getOrElse(Array.head(all(path)), () => "");
  const has = (path: string) => one(path) !== "";
  const every = everyElement(root);
  const named = (test: RegExp) =>
    Array.map(
      Array.filter(every, ({ localName = "" }) => test.test(localName)),
      (element) => String.trim(Xml.text(element)),
    );
  const isCredit = root.localName === "CreditNote";
  const line = isCredit ? "CreditNoteLine" : "InvoiceLine";
  const isTaxed = Array.some(all(`${line}/Item/ClassifiedTaxCategory/ID`), (category) => category !== "O");
  const currency = one("DocumentCurrencyCode");

  /** The county from the list, and in Bucharest the sector in place of the town. */
  const isPlaced = (party: string) => {
    const [country, county, town] = [
      one(`${party}/PostalAddress/Country/IdentificationCode`),
      one(`${party}/PostalAddress/CountrySubentity`),
      one(`${party}/PostalAddress/CityName`),
    ];
    return {
      county: country !== "RO" || Array.some(counties, (code) => county === `RO-${code}`),
      sector: country !== "RO" || county !== "RO-B" || /^SECTOR[1-6]$/u.test(town),
    };
  };

  const kept: Readonly<Record<string, boolean>> = {
    "BR-RO-001": one("CustomizationID") === "urn:cen.eu:en16931:2017#compliant#urn:efactura.mfinante.ro:CIUS-RO:1.0.1",
    "BR-RO-010": /\d/u.test(one("ID")),
    "BR-RO-020": isCredit ? one("CreditNoteTypeCode") === "381" : /^(?:380|384|389|751)$/u.test(one("InvoiceTypeCode")),
    "BR-RO-030": currency === "RON" || one("TaxCurrencyCode") === "RON",
    "BR-RO-065": !isTaxed || has(`${seller}/PartyTaxScheme/CompanyID`),
    "BR-RO-081": has(`${seller}/PostalAddress/StreetName`),
    "BR-RO-082": has(`${buyer}/PostalAddress/StreetName`),
    "BR-RO-091": has(`${seller}/PostalAddress/CityName`),
    "BR-RO-092": has(`${buyer}/PostalAddress/CityName`),
    "BR-RO-100": isPlaced(seller).sector,
    "BR-RO-101": isPlaced(buyer).sector,
    "BR-RO-110": isPlaced(seller).county,
    "BR-RO-111": isPlaced(buyer).county,
    "BR-RO-120": !isTaxed || has(`${buyer}/PartyLegalEntity/CompanyID`) || has(`${buyer}/PartyTaxScheme/CompanyID`),
    "BR-RO-A020": all("Note").length <= 20,
    "BR-RO-DT": Array.every(named(/Date$/u), isDate),
    "BR-DEC": Array.every(named(/Amount$/u), (amount) => /^-?\d+(?:\.\d{1,2})?$/u.test(amount)),
    "BR-27": Array.every(named(/^PriceAmount$/u), (amount) => !String.startsWith("-")(amount)),
    ...Record.map(longest, ([most, ...paths]) =>
      Array.every(Array.flatMap(paths, all), (text) => Array.fromIterable(text).length <= most),
    ),
  };
  return Record.keys(Record.filter(kept, (isKept) => !isKept));
};
