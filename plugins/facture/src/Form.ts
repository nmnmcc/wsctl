/**
 * An invoice in UBL 2.1 as the reform in France wants it: in the profile EN 16931 with the rules BR-FR of the standard
 * XP Z12-012. A debit note is a further invoice there, which names the one before it.
 *
 * @see https://fnfe-mpe.org/ressources/
 */
import { Failure, type InvoiceSystem, Money, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Match, Option, pipe, String, Struct } from "effect";
import type { Xml as Tree } from "effect/encoding";

import { type Endpoint, ownVatIdIn, type Party } from "./Parties.ts";

const { Amount, Rate } = Money;
type Document = InvoiceSystem.Document;
type Line = Document["lines"][number];
type Part = Tree.Element;

const roots = {
  Invoice: "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
  CreditNote: "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2",
};
const namespaces = {
  "xmlns:cac": "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  "xmlns:cbc": "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
};

const cac = (name: string, ...children: ReadonlyArray<Part>) => Xml.element(`cac:${name}`, ...children);
const cbc = (name: string, text: string, attributes: Tree.Element["attributes"] = {}): Part => ({
  ...Xml.element(`cbc:${name}`, text),
  attributes,
});

/** What no text may hold: control characters, and what Unicode keeps for no character. */
const forbidden = /[\p{Cc}\p{Cs}\p{Noncharacter_Code_Point}\s]+/gu;

/** The most characters of a name, and of a text such as a note. */
const longestName = 255;
export const longestText = 1024;

/** What somebody has typed, in one line and no longer than it may be. */
const lineOf = (text: string, longest = longestName) =>
  pipe(
    text,
    String.replace(forbidden, " "),
    String.trim,
    Array.fromIterable,
    Array.take(longest),
    Array.join(""),
    String.trimEnd,
  );

/** An element for it, or none if nothing is left, as an empty one is against the standard. */
const typed = (name: string, text: string, longest?: number) => {
  const line = lineOf(text, longest);
  return line === "" ? [] : [cbc(name, line)];
};

/** An element that has to be there. */
const named = (name: string, text: string) => cbc(name, lineOf(text) || "-");

/** A note without what would make it another one of those that the law wants, each of which stands there once. */
const uncoded = (text: string) => lineOf(String.replace(/#[A-Z]{3}#/gu, " ")(text), longestText);

/** How VAT is owed, by which some things are said differently. */
export type Scheme = "payments" | "debits" | "franchise";

/** What decides how the form is filled in, apart from the document. */
export interface Circumstances {
  readonly siren: string;
  /** Where the seller receives. */
  readonly endpoint: Endpoint;
  readonly buyer: Party;
  readonly scheme: Scheme;
  /** What every invoice has to say of late payment (PMD), of the costs of recovery (PMT) and of early payment (AAB). */
  readonly notes: Readonly<Record<"PMD" | "PMT" | "AAB", string>>;
  /** The invoice that a note corrects, if the platform has it. */
  readonly original: Document | null;
}

/** What numbers of documents are made of, and how long they are at most. */
const isNumber = (text: string) => /^[\w+/-]{1,35}$/u.test(text);

/** The rates of France, in thousandths of a percent, with those of Corsica, of the parts overseas and of earlier years. */
const rates = [900, 1_050, 1_750, 2_100, 5_500, 7_000, 8_500, 9_200, 9_600, 10_000, 13_000, 19_600, 20_000, 20_600];

/** What stands beside a sum on which no tax is charged. */
interface Reason {
  readonly code: string;
  readonly text: string;
}

/** How a line is taxed, in the words of EN 16931, which has G for what is sold outside of the Union. */
interface Taxed {
  readonly category: Line["category"] | "G";
  readonly rate: Money.Rate.Rate;
  readonly reason: Reason | null;
}

const isSame = (one: Taxed, other: Taxed) => one.category === other.category && one.rate === other.rate;

const anew = "Then take the invoice back with a credit note, and issue another one.";

const taxedAs = Effect.fnUntraced(function* (
  { category, taxes: [tax, second] }: Line,
  { reason, seller }: Document,
  { buyer, scheme }: Circumstances,
): Effect.fn.Return<Taxed, Failure.ModuleError> {
  const untaxed = (as: Taxed["category"], because: Reason | null): Taxed => ({
    category: as,
    rate: Rate.zero,
    reason: because,
  });
  // The standard wants a VAT number of whoever sells abroad under G.
  const isExported = buyer.place === "outside" && ownVatIdIn(seller.taxId) !== null;
  if ((category === "AE" || category === "O") && isExported) return untaxed("G", { code: "VATEX-EU-G", text: "" });
  return yield* Match.value(category).pipe(
    Match.when("S", () => {
      if (second !== undefined)
        return Failure.refused("The form has a place for one tax on each line, and this document has two.");
      const { rate } = tax ?? { rate: Rate.zero };
      return Array.contains(rates, rate) || (buyer.sale === "B2CINT" && rate % 10 === 0)
        ? Effect.succeed<Taxed>({ category, rate, reason: null })
        : Failure.refused(
            `The platforms take only the VAT rates of France, and ${Rate.format(rate)} % is none of them. Correct the tax rules. ${anew}`,
          );
    }),
    Match.when("AE", () =>
      buyer.siren === null && buyer.vatId === null
        ? Failure.refused(
            `The buyer owes the VAT, and their VAT number is not known. Have the customer enter it. ${anew}`,
          )
        : Effect.succeed(untaxed(category, { code: "VATEX-EU-AE", text: "Autoliquidation" })),
    ),
    Match.when("E", () => {
      if (scheme === "franchise")
        return Effect.succeed(untaxed(category, { code: "VATEX-FR-FRANCHISE", text: reason }));
      return lineOf(reason) === ""
        ? Failure.refused(
            `The document has to say by which law no VAT is charged. Enter it in Settings → E-invoices as the reason for no tax. ${anew}`,
          )
        : Effect.succeed(untaxed(category, { code: "", text: reason }));
    }),
    Match.when("O", () => Effect.succeed(untaxed(category, { code: "VATEX-EU-O", text: reason }))),
    Match.when("Z", () => Effect.succeed(untaxed(category, null))),
    Match.exhaustive,
  );
});

const taxScheme = (name = "VAT") => cac("TaxScheme", cbc("ID", name));

/** What is not subject to the tax has no rate. */
const percentOf = ({ category, rate }: Taxed) => (category === "O" ? [] : [cbc("Percent", Rate.format(rate))]);

const reasonOf = ({ reason }: Taxed) =>
  reason === null
    ? []
    : [...typed("TaxExemptionReasonCode", reason.code), ...typed("TaxExemptionReason", reason.text, longestText)];

/** Of some buyers no more than the country is known. */
const addressOf = (address: Document["buyer"]["address"]) => {
  const { area, country, lines, locality, postcode } =
    address.lines === undefined ? { ...address, lines: [], locality: "", postcode: "" } : address;
  const [first = "", second = "", ...others] = lines;
  return cac(
    "PostalAddress",
    ...typed("StreetName", first),
    ...typed("AdditionalStreetName", second),
    ...typed("CityName", locality),
    ...typed("PostalZone", postcode),
    ...typed("CountrySubentity", area),
    ...Array.map(typed("Line", Array.join(others, ", ")), (line) => cac("AddressLine", line)),
    cac("Country", cbc("IdentificationCode", country)),
  );
};

const endpoint = ({ scheme, value }: Endpoint) => cbc("EndpointID", value, { schemeID: scheme });
const legalId = (siren: string) => cbc("CompanyID", siren, { schemeID: "0002" });

/** Without a VAT number, a seller is known to the tax office by the SIREN. */
const sellerOf = ({ seller }: Document, { endpoint: at, siren }: Circumstances, isOutside: boolean) => {
  const vatId = ownVatIdIn(seller.taxId);
  const taxId =
    vatId === null
      ? [cac("PartyTaxScheme", cbc("CompanyID", siren), taxScheme("LOC"))]
      : [cac("PartyTaxScheme", cbc("CompanyID", vatId), taxScheme())];
  const contact = [...typed("Telephone", seller.phone), ...typed("ElectronicMail", seller.email)];
  return cac(
    "AccountingSupplierParty",
    cac(
      "Party",
      endpoint(at),
      addressOf(seller.address),
      ...(isOutside ? [] : taxId),
      cac(
        "PartyLegalEntity",
        named("RegistrationName", seller.name),
        legalId(siren),
        ...typed("CompanyLegalForm", seller.registration),
      ),
      ...(Array.isReadonlyArrayEmpty(contact) ? [] : [cac("Contact", ...contact)]),
    ),
  );
};

const buyerOf = ({ buyer }: Document, { endpoint: at, siren, vatId }: Party, isOutside: boolean) =>
  cac(
    "AccountingCustomerParty",
    cac(
      "Party",
      endpoint(at),
      addressOf(buyer.address),
      ...(vatId === null || isOutside ? [] : [cac("PartyTaxScheme", cbc("CompanyID", vatId), taxScheme())]),
      cac("PartyLegalEntity", named("RegistrationName", buyer.name), ...(siren === null ? [] : [legalId(siren)])),
    ),
  );

/** How an invoice is paid. What a credit note gives back goes the way that it came. */
const paymentOf = ({ account, currency, kind, means, number }: Document) => {
  if (kind === "credit_note") return [];
  // Whoever pays through a provider, by card, by their account there or by a debit, pays on its pages.
  if (means !== null && means !== "transfer")
    return [cac("PaymentMeans", cbc("PaymentMeansCode", "68"), cbc("PaymentID", number))];
  if (account === null) return [];
  const id = String.replace(/\s/gu, "")(account.id);
  const isSepa = currency.code === "EUR" && /^[A-Z]{2}\d{2}[A-Z\d]{11,30}$/u.test(id);
  return Array.map(typed("ID", id), (own) =>
    cac(
      "PaymentMeans",
      cbc("PaymentMeansCode", isSepa ? "58" : "30"),
      cbc("PaymentID", number),
      cac(
        "PayeeFinancialAccount",
        own,
        ...typed("Name", account.name),
        ...Array.map(typed("ID", account.bic), (bic) => cac("FinancialInstitutionBranch", bic)),
      ),
    ),
  );
};

/** The list that a code of goods or services is from, as UNTDID 7143 names it. */
const listOf = (given: string) =>
  /^\d{8}$/u.test(given) ? "TSP" : /^(?!99)\d{4}(?:\d{2})?$/u.test(given) ? "HS" : "CG";

/** Fills in the form for a document. */
export const fill = Effect.fnUntraced(function* (document: Document, circumstances: Circumstances) {
  const { corrects, currency, issuedOn, kind, lines, number, paid, total } = document;
  const { buyer, notes, original, scheme } = circumstances;
  if (currency.decimals > 2)
    return yield* Failure.refused(
      `The form takes amounts with two decimals, and those in ${currency.code} have ${currency.decimals}.`,
    );
  if (kind !== "invoice" && corrects === null)
    return yield* Failure.refused("The note does not say which invoice it corrects.");
  const numbers = corrects === null ? [number] : [number, corrects.number];
  const wrong = Array.findFirst(numbers, (one) => !isNumber(one));
  if (Option.isSome(wrong))
    return yield* Failure.refused(
      `The platforms take no document with the number ${wrong.value}. A number has at most 35 letters, digits and the signs - _ + and /. Change the format in Settings → Document numbers. ${anew}`,
    );

  const taxed = yield* Effect.forEach(lines, (line) =>
    Effect.map(taxedAs(line, document, circumstances), (tax) => ({
      ...line,
      tax,
      charged: Amount.sumAll(Array.map(line.taxes, Struct.get("amount"))),
    })),
  );
  const sums = Array.map(Array.dedupeWith(Array.map(taxed, Struct.get("tax")), isSame), (tax) => {
    const there = Array.filter(taxed, (line) => isSame(line.tax, tax));
    return {
      ...tax,
      net: Amount.sumAll(Array.map(there, Struct.get("net"))),
      charged: Amount.sumAll(Array.map(there, Struct.get("charged"))),
    };
  });
  // Such a document names no VAT number, neither of the seller nor of the buyer.
  const isOutside = Array.some(sums, ({ category }) => category === "O");
  if (isOutside && sums.length > 1)
    return yield* Failure.refused(
      `The form has no place for something outside of the scope of VAT beside anything else. Take the invoice back with a credit note, and issue one for each.`,
    );

  const isCredit = kind === "credit_note";
  const root = isCredit ? "CreditNote" : "Invoice";
  const money = (name: string, amount: Money.Amount.Amount) =>
    cbc(name, Amount.format(amount, currency.decimals), { currencyID: currency.code });
  const net = Amount.sumAll(Array.map(taxed, Struct.get("net")));
  const vat = Amount.sumAll(Array.map(taxed, Struct.get("charged")));

  // A note is converted with the rate of its invoice, as it changes what was declared with that.
  const { rate } = (original ?? document).exchange;
  const inEuro = Amount.quotient(
    BigInt(vat) * BigInt(Math.round(rate * 10_000_000_000)),
    10n ** BigInt(8 + currency.decimals),
  );
  const isForeign = currency.code !== "EUR";
  const due = Amount.subtract(total, paid);

  const free = uncoded(document.note);

  return yield* Effect.orDie(
    Xml.write({
      name: root,
      attributes: { xmlns: roots[root], ...namespaces },
      children: [
        cbc("CustomizationID", "urn:cen.eu:en16931:2017"),
        // Services, as everything that is sold here is.
        cbc("ProfileID", "S1"),
        cbc("ID", number),
        cbc("IssueDate", issuedOn),
        ...(isCredit || document.dueOn === null || due <= 0 ? [] : [cbc("DueDate", document.dueOn)]),
        cbc(`${root}TypeCode`, isCredit ? "381" : "380"),
        ...Array.map(Struct.keys(notes), (name) => cbc("Note", `#${name}#${uncoded(notes[name])}`)),
        cbc("Note", `#BAR#${buyer.sale}`),
        ...(free === "" ? [] : [cbc("Note", free)]),
        cbc("DocumentCurrencyCode", currency.code),
        ...(isForeign ? [cbc("TaxCurrencyCode", "EUR")] : []),
        ...typed("BuyerReference", document.reference),
        // Without this, the tax on services is owed once they are paid.
        ...(scheme === "debits" ? [cac("InvoicePeriod", cbc("DescriptionCode", "3"))] : []),
        ...Array.map(typed("ID", document.purchaseOrder), (order) => cac("OrderReference", order)),
        ...(corrects === null
          ? []
          : [
              cac(
                "BillingReference",
                cac("InvoiceDocumentReference", cbc("ID", corrects.number), cbc("IssueDate", corrects.issuedOn)),
              ),
            ]),
        sellerOf(document, circumstances, isOutside),
        buyerOf(document, buyer, isOutside),
        ...paymentOf(document),
        cac(
          "TaxTotal",
          money("TaxAmount", vat),
          ...Array.map(sums, (sum) =>
            cac(
              "TaxSubtotal",
              money("TaxableAmount", sum.net),
              money("TaxAmount", sum.charged),
              cac("TaxCategory", cbc("ID", sum.category), ...percentOf(sum), ...reasonOf(sum), taxScheme()),
            ),
          ),
        ),
        ...(isForeign ? [cac("TaxTotal", cbc("TaxAmount", Amount.format(inEuro, 2), { currencyID: "EUR" }))] : []),
        cac(
          "LegalMonetaryTotal",
          money("LineExtensionAmount", net),
          money("TaxExclusiveAmount", net),
          money("TaxInclusiveAmount", total),
          ...(paid === 0 ? [] : [money("PrepaidAmount", paid)]),
          money("PayableAmount", due),
        ),
        ...Array.map(taxed, (line, index) =>
          cac(
            `${root}Line`,
            cbc("ID", `${index + 1}`),
            // A price is never below zero, so what is taken off has a quantity below it.
            cbc(isCredit ? "CreditedQuantity" : "InvoicedQuantity", line.net < 0 ? "-1" : "1", { unitCode: "C62" }),
            money("LineExtensionAmount", line.net),
            ...(line.period === null
              ? []
              : [cac("InvoicePeriod", cbc("StartDate", line.period.start), cbc("EndDate", line.period.end))]),
            cac(
              "Item",
              named("Name", line.description),
              ...Array.map(typed("ItemClassificationCode", line.code), (given) =>
                cac("CommodityClassification", { ...given, attributes: { listID: listOf(line.code) } }),
              ),
              cac("ClassifiedTaxCategory", cbc("ID", line.tax.category), ...percentOf(line.tax), taxScheme()),
            ),
            cac("Price", money("PriceAmount", Amount.Amount.make(Math.abs(line.net)))),
          ),
        ),
      ],
    }),
  );
});
