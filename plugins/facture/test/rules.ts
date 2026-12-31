/**
 * The rules for invoices in France that a document of wsctl can break, one by one: those of the standard XP Z12-012, which
 * begin with BR-FR, and what of EN 16931 depends on the sums and the reasons. They were written from version 1.5 of that
 * standard, and are no copy of its Schematron.
 */
import { Money, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Equal, Option, pipe, Record, String, Struct } from "effect";
import type { Xml as Tree } from "effect/encoding";

type Part = Tree.Element;
const { Amount } = Money;

/** The elements at a path below an element. */
const at =
  (path: string) =>
  (root: Part): ReadonlyArray<Part> =>
    Array.reduce(String.split("/")(path), [root], (parts, name) =>
      Array.flatMap(parts, (part) => Array.filter(Xml.elementsIn(part), (child) => child.name === name)),
    );

const textOf = ({ children }: Part) => Array.join(Array.filter(children, String.isString), "");
const said = (path: string) => (root: Part) => Array.map(at(path)(root), textOf);
const one = (path: string) => (root: Part) => said(path)(root)[0] ?? "";

const everywhere = (part: Part): ReadonlyArray<Part> => [part, ...Array.flatMap(Xml.elementsIn(part), everywhere)];
const allNamed = (pattern: RegExp) => (root: Part) => Array.filter(everywhere(root), ({ name }) => pattern.test(name));

/** An amount with two decimals at most, in the hundredth part of its unit. */
const cents = (text: string) => Option.getOrThrow(Amount.parse(text, 2));
const sumOf = (texts: ReadonlyArray<string>) => Amount.sumAll(Array.map(texts, cents));

const supplier = "cac:AccountingSupplierParty/cac:Party";
const customer = "cac:AccountingCustomerParty/cac:Party";
const subtotal = "cac:TaxTotal/cac:TaxSubtotal";
const totals = "cac:LegalMonetaryTotal";
const linesOf = (root: Part) => at(`cac:${root.name}Line`)(root);

const isNumber = (text: string) => /^[A-Za-z0-9+\-_/]{1,35}$/u.test(text);
const notesOf = said("cbc:Note");
const saleOf = (root: Part) =>
  Array.getSomes(Array.map(notesOf(root), (note) => Option.fromNullishOr(/^#BAR#(.*)$/u.exec(note)?.[1])));
const isBetweenCompanies = (root: Part) => saleOf(root)[0] === "B2B";
const endpoints = (root: Part) => [
  ...at(`${supplier}/cbc:EndpointID`)(root),
  ...at(`${customer}/cbc:EndpointID`)(root),
];
const categoriesOf = said(`${subtotal}/cac:TaxCategory/cbc:ID`);
const percents = "0 0.9 1.05 1.75 2.1 5.5 7 8.5 9.2 9.6 10 13 19.6 20 20.6";
const processes = "B1 S1 M1 B2 S2 M2 B4 S4 M4 S5 S6 B7 S7 B8 S8 M8";
const isAmong = (all: string) => (text: string) => Array.contains(String.split(" ")(all), text);
const isSiren = (part: Part) => part.attributes["schemeID"] === "0002" && /^\d{9}$/u.test(textOf(part));

const decimals = (text: string) => String.split(".")(text)[1]?.length ?? 0;

/** What is taxed in the same way, as lines and sums name it. */
const kindIn = (path: string) => (part: Part) => `${one(`${path}/cbc:ID`)(part)} ${one(`${path}/cbc:Percent`)(part)}`;

const rules: Readonly<Record<string, (root: Part) => boolean>> = {
  "BR-FR-01, 02": (root) =>
    Array.every(
      [one("cbc:ID")(root), ...said("cac:BillingReference/cac:InvoiceDocumentReference/cbc:ID")(root)],
      isNumber,
    ),
  "BR-FR-03": (root) => Array.every(allNamed(/Date$/u)(root), (date) => /^20\d{2}-\d{2}-\d{2}$/u.test(textOf(date))),
  "BR-FR-04": (root) =>
    root.name === "Invoice"
      ? one("cbc:InvoiceTypeCode")(root) === "380"
      : one("cbc:CreditNoteTypeCode")(root) === "381",
  "BR-FR-05, 06": (root) => {
    const all = Array.join(notesOf(root), "");
    return Array.every(["#PMT#", "#PMD#", "#AAB#"], (code) => String.split(code)(all).length === 2);
  },
  "BR-FR-08": (root) => isAmong(processes)(one("cbc:ProfileID")(root)),
  "BR-FR-10, 32": (root) => {
    const ids = at(`${supplier}/cac:PartyLegalEntity/cbc:CompanyID`)(root);
    return ids.length === 1 && Array.every(ids, isSiren);
  },
  "BR-FR-11, 32": (root) => {
    const ids = at(`${customer}/cac:PartyLegalEntity/cbc:CompanyID`)(root);
    return ids.length === (isBetweenCompanies(root) ? 1 : 0) && Array.every(ids, isSiren);
  },
  "BR-FR-12, 13": (root) => endpoints(root).length === 2 && Array.every(endpoints(root), (part) => textOf(part) !== ""),
  "BR-FR-15": (root) => Array.every(categoriesOf(root), isAmong("S E AE K G O Z")),
  "BR-FR-16": (root) =>
    saleOf(root)[0] === "B2CINT" || Array.every(Array.map(allNamed(/^cbc:Percent$/u)(root), textOf), isAmong(percents)),
  "BR-FR-20, 31": (root) =>
    saleOf(root).length === 1 && Array.every(saleOf(root), isAmong("B2B B2BINT B2C B2CINT OUTOFSCOPE ARCHIVEONLY")),
  "BR-FR-21": (root) =>
    !isBetweenCompanies(root) ||
    Array.every(
      at(`${customer}/cbc:EndpointID`)(root),
      (part) =>
        part.attributes["schemeID"] === "0225" &&
        String.startsWith(one(`${customer}/cac:PartyLegalEntity/cbc:CompanyID`)(root))(textOf(part)),
    ),
  "BR-FR-23": (root) =>
    Array.every(
      endpoints(root),
      (part) => part.attributes["schemeID"] !== "0225" || /^[A-Za-z0-9+\-_.]+$/u.test(textOf(part)),
    ),
  "BR-FR-25": (root) => Array.every(endpoints(root), (part) => textOf(part).length <= 125),
  "BR-FR-CO-05": (root) => {
    const reference = "cac:BillingReference/cac:InvoiceDocumentReference";
    const isNamed = one(`${reference}/cbc:ID`)(root) !== "" && one(`${reference}/cbc:IssueDate`)(root) !== "";
    return root.name === "Invoice" || isNamed;
  },
  "BR-FR-CO-07": (root) => Array.every(said("cbc:DueDate")(root), (date) => date >= one("cbc:IssueDate")(root)),
  "BR-FR-CO-10": (root) =>
    Array.every(
      [...endpoints(root), ...Array.flatMap(allNamed(/^cac:PartyLegalEntity$/u)(root), at("cbc:CompanyID"))],
      ({ attributes }) => attributes["schemeID"] !== undefined,
    ),
  "BR-FR-CO-12": (root) => {
    const own = one("cbc:DocumentCurrencyCode")(root);
    const currencies = Array.map(
      at("cac:TaxTotal/cbc:TaxAmount")(root),
      ({ attributes }) => attributes["currencyID"] ?? "",
    );
    const wanted =
      own === "EUR" ? { declared: [], currencies: [own] } : { declared: ["EUR"], currencies: [own, "EUR"] };
    return (
      Array.join(said("cbc:TaxCurrencyCode")(root), " ") === Array.join(wanted.declared, " ") &&
      Array.join(currencies, " ") === Array.join(wanted.currencies, " ")
    );
  },
  "BR-FR-CO-16": (root) =>
    Array.every(
      at(`${subtotal}/cac:TaxCategory`)(root),
      (category) =>
        one("cbc:TaxExemptionReasonCode")(category) !== "VATEX-FR-FRANCHISE" ||
        (one("cbc:ID")(category) === "E" && one(`${supplier}/cac:PartyTaxScheme/cbc:CompanyID`)(root) !== ""),
    ),
  "BR-FR-DEC-01": (root) =>
    Array.every(allNamed(/Amount$/u)(root), (part) => decimals(textOf(part)) <= 2 && textOf(part).length <= 19),
  "BR-FR-DEC-02": (root) =>
    Array.every(allNamed(/edQuantity$/u)(root), (part) => /^-?\d+(?:\.\d{1,4})?$/u.test(textOf(part))),
  "BR-FR-DEC-03": (root) =>
    Array.every(allNamed(/^cbc:PriceAmount$/u)(root), (part) => /^\d+(?:\.\d{1,6})?$/u.test(textOf(part))),
  "BR-FR-DEC-04": (root) =>
    Array.every(allNamed(/^cbc:Percent$/u)(root), (part) => /^\d{1,2}(?:\.\d{1,2})?$/u.test(textOf(part))),
  "the lengths of the annex": (root) =>
    Array.every(
      [
        { all: notesOf(root), longest: 1024 + String.length("#PMD#") },
        { all: Array.flatMap(linesOf(root), said("cac:Item/cbc:Name")), longest: 255 },
        { all: Array.map(allNamed(/^cbc:TaxExemptionReason$/u)(root), textOf), longest: 1024 },
        { all: Array.map(allNamed(/^cbc:TaxExemptionReasonCode$/u)(root), textOf), longest: 30 },
        { all: Array.map(allNamed(/^cbc:CompanyID$/u)(root), textOf), longest: 18 },
      ],
      ({ all, longest }) => Array.every(all, (text) => Array.fromIterable(text).length <= longest),
    ),
  "BR-CO-10, 13, 14, 15, 16": (root) => {
    const total = (name: string) => cents(one(`${totals}/cbc:${name}`)(root) || "0");
    const net = sumOf(Array.flatMap(linesOf(root), said("cbc:LineExtensionAmount")));
    const vat = cents(one("cac:TaxTotal/cbc:TaxAmount")(root));
    return (
      net === total("LineExtensionAmount") &&
      net === total("TaxExclusiveAmount") &&
      vat === sumOf(said(`${subtotal}/cbc:TaxAmount`)(root)) &&
      Amount.sum(net, vat) === total("TaxInclusiveAmount") &&
      Amount.subtract(total("TaxInclusiveAmount"), total("PrepaidAmount")) === total("PayableAmount")
    );
  },
  "BR-S-08 and those like it": (root) => {
    const lines = pipe(
      linesOf(root),
      Array.groupBy(kindIn("cac:Item/cac:ClassifiedTaxCategory")),
      Record.map((all) => Amount.sumAll(Array.map(all, (part) => cents(one("cbc:LineExtensionAmount")(part))))),
    );
    const sums = Record.fromEntries(
      Array.map(at(subtotal)(root), (part) => [kindIn("cac:TaxCategory")(part), cents(one("cbc:TaxableAmount")(part))]),
    );
    return Equal.equals(lines, sums);
  },
  "BR-E-10 and those like it": (root) =>
    Array.every(at(`${subtotal}/cac:TaxCategory`)(root), (category) => {
      const isTold = Array.isReadonlyArrayNonEmpty([
        ...said("cbc:TaxExemptionReasonCode")(category),
        ...said("cbc:TaxExemptionReason")(category),
      ]);
      return isTold === !isAmong("S Z")(one("cbc:ID")(category));
    }),
  "BR-O-02, 05, 11": (root) =>
    !Array.contains(categoriesOf(root), "O") ||
    (categoriesOf(root).length === 1 &&
      Array.isReadonlyArrayEmpty(allNamed(/^cbc:Percent$/u)(root)) &&
      Array.isReadonlyArrayEmpty(allNamed(/^cac:PartyTaxScheme$/u)(root))),
  "BR-61": (root) =>
    Array.every(
      at("cac:PaymentMeans")(root),
      (means) =>
        !isAmong("30 58")(one("cbc:PaymentMeansCode")(means)) || one("cac:PayeeFinancialAccount/cbc:ID")(means) !== "",
    ),
};

/** The rules that a file breaks. */
export const brokenIn = (content: string) =>
  Effect.map(Effect.orDie(Xml.elementsAt(["*"], content)), (roots) =>
    Array.flatMap(roots, (root) => Array.filter(Struct.keys(rules), (name) => rules[name]?.(root) !== true)),
  );
