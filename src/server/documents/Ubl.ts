/**
 * A description in UBL 2.1, as EN 16931 binds it, with what Peppol BIS Billing 3.0, its variants for some countries and
 * XRechnung add: an invoice or a debit note is an `Invoice`, a credit note a `CreditNote`.
 *
 * @see https://docs.peppol.eu/poacc/billing/3.0/syntax/ubl-invoice/tree/
 * @see https://docs.peppol.eu/poac/aunz/pint-aunz/
 * @see https://docs.peppol.eu/poac/jp/pint-jp/
 * @see https://docs.peppol.eu/poac/sg/pint-sg/
 */
import { Array, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as Electronic from "#domain/Electronic";
import * as Rate from "#domain/Rate";

import { type Child, element, write } from "./Xml.ts";

const namespaces = {
  cac: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  cbc: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
};

const roots = {
  Invoice: "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
  CreditNote: "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2",
};

const cbc = (name: string, text: string, attributes: Readonly<Record<string, string>> = {}) =>
  element(`cbc:${name}`, attributes, text);
const cac = (name: string, ...children: ReadonlyArray<Child>) => element(`cac:${name}`, {}, ...children);

const addressOf = (address: Electronic.PostalAddress | null) =>
  address === null
    ? null
    : cac(
        "PostalAddress",
        cbc("StreetName", address.lines[0] ?? ""),
        cbc("AdditionalStreetName", address.lines[1] ?? ""),
        cbc("CityName", address.city),
        cbc("PostalZone", address.postcode),
        cbc("CountrySubentity", address.subdivision),
        cac("AddressLine", cbc("Line", address.lines[2] ?? "")),
        cac("Country", cbc("IdentificationCode", address.country)),
      );

const endpointOf = (endpoint: Electronic.Endpoint | null) =>
  endpoint === null ? null : cbc("EndpointID", endpoint.value, { schemeID: endpoint.scheme });

/** BT-31 and BT-48 are numbers for the value added tax; BT-32 is a number for other taxes, by the code of XRechnung. */
const taxSchemeOf = (number: string, scheme: string) =>
  cac("PartyTaxScheme", cbc("CompanyID", number), cac("TaxScheme", cbc("ID", scheme)));

/** What everything here is taxed by. Japan keeps to the word of Europe for its consumption tax. */
const schemeOf = ({ variant }: Pick<Electronic.Description, "variant">) =>
  variant === "aunz" || variant === "sg" ? "GST" : "VAT";

/** BT-151, BT-152: what is not subject to the tax has no rate, which BR-O-05 and BR-NG-05-GST-SG say. */
const categorized = (
  name: string,
  scheme: string,
  { category, rate }: Pick<Electronic.Line, "category" | "rate">,
  ...reasons: ReadonlyArray<Child>
) =>
  cac(
    name,
    cbc("ID", category),
    category === "O" || category === "NG" ? null : cbc("Percent", Rate.format(rate)),
    ...reasons,
    cac("TaxScheme", cbc("ID", scheme)),
  );

/**
 * BT-30 and BT-47: how a company is registered. In Australia and New Zealand, that is the number by which it takes part in
 * Peppol as well.
 */
const registeredAs = (
  { variant }: Pick<Electronic.Description, "variant">,
  endpoint: Electronic.Endpoint | null,
  registration: string,
) =>
  variant === "aunz" && endpoint !== null
    ? cbc("CompanyID", endpoint.value, { schemeID: endpoint.scheme })
    : cbc("CompanyID", registration);

/** The taxes in the currency of the country, and for Singapore the sums as well. */
const nationalOf = (description: Electronic.Description) => {
  const { decimals, exchange, subtotals, variant } = description;
  if (exchange === null) return { totals: null, sums: [] };
  const worth = (amount: Amount.Amount) =>
    Amount.Amount.make(Math.round(amount * exchange.rate * 10 ** (exchange.decimals - decimals)));
  const money = (amount: Amount.Amount) =>
    cbc("TaxAmount", Amount.format(amount, exchange.decimals), { currencyID: exchange.currency });
  const taxes = Array.map(subtotals, (subtotal) => ({ subtotal, tax: worth(subtotal.tax) }));
  const tax = Amount.sumAll(Array.map(taxes, Struct.get("tax")));
  const untaxed = worth(Electronic.untaxedOf(description));
  const sum = (code: string, amount: Amount.Amount) =>
    cac(
      "AdditionalDocumentReference",
      cbc("ID", exchange.currency),
      cbc("DocumentTypeCode", code),
      cbc("DocumentDescription", Amount.format(amount, exchange.decimals)),
    );
  return {
    totals: cac(
      "TaxTotal",
      money(tax),
      // Japan wants them for each rate. What is not taxed stands once in the whole document, which the rules count.
      ...(variant === "jp"
        ? Array.map(
            Array.filter(taxes, ({ subtotal }) => subtotal.rate > 0),
            ({ subtotal, tax: part }) =>
              cac("TaxSubtotal", money(part), categorized("TaxCategory", schemeOf(description), subtotal)),
          )
        : []),
    ),
    sums:
      variant === "sg" ? [sum("sgdtotal-excl-gst", untaxed), sum("sgdtotal-incl-gst", Amount.sum(untaxed, tax))] : [],
  };
};

/** An invoice, a credit note or a debit note in UBL. */
export const ubl = (description: Electronic.Description): string => {
  const { buyer, currency, decimals, lines, payment, seller, subtotals } = description;
  const isCredit = description.type === "381";
  const root = isCredit ? "CreditNote" : "Invoice";
  const money = (name: string, amount: Amount.Amount) =>
    cbc(name, Amount.format(amount, decimals), { currencyID: currency });
  const { customization, process } = Electronic.identifiersOf(description);
  const { charges, exchange, variant } = description;
  const scheme = schemeOf(description);
  const national = nationalOf(description);
  // Japan wants to know when something was supplied, which is on its day unless a line says it.
  const isOfOneDay = variant === "jp" && Array.every(lines, ({ period }) => period === null);
  return write(
    element(
      root,
      { xmlns: roots[root], "xmlns:cac": namespaces.cac, "xmlns:cbc": namespaces.cbc },
      cbc("CustomizationID", customization),
      cbc("ProfileID", process),
      cbc("ID", description.number),
      variant === "sg" ? cbc("UUID", description.id) : null,
      cbc("IssueDate", description.issuedOn),
      isCredit ? null : cbc("DueDate", description.dueOn ?? ""),
      cbc(isCredit ? "CreditNoteTypeCode" : "InvoiceTypeCode", description.type),
      cbc("Note", description.note),
      cbc("DocumentCurrencyCode", currency),
      cbc("TaxCurrencyCode", exchange?.currency ?? ""),
      cbc("BuyerReference", description.buyerReference),
      isOfOneDay
        ? cac("InvoicePeriod", cbc("StartDate", description.issuedOn), cbc("EndDate", description.issuedOn))
        : null,
      cac("OrderReference", cbc("ID", description.purchaseOrder)),
      description.preceding === null
        ? null
        : cac(
            "BillingReference",
            cac(
              "InvoiceDocumentReference",
              cbc("ID", description.preceding.number),
              cbc("IssueDate", description.preceding.issuedOn),
            ),
          ),
      ...national.sums,
      cac(
        "AccountingSupplierParty",
        cac(
          "Party",
          endpointOf(seller.endpoint),
          addressOf(seller.address),
          seller.vatId === "" ? null : taxSchemeOf(seller.vatId, scheme),
          seller.taxNumber === "" ? null : taxSchemeOf(seller.taxNumber, "FC"),
          cac(
            "PartyLegalEntity",
            cbc("RegistrationName", seller.name),
            registeredAs(description, seller.endpoint, seller.registration),
          ),
          cac(
            "Contact",
            cbc("Name", seller.contact.name),
            cbc("Telephone", seller.contact.phone),
            cbc("ElectronicMail", seller.contact.email),
          ),
        ),
      ),
      cac(
        "AccountingCustomerParty",
        cac(
          "Party",
          endpointOf(buyer.endpoint),
          addressOf(buyer.address),
          buyer.vatId === "" ? null : taxSchemeOf(buyer.vatId, scheme),
          cac("PartyLegalEntity", cbc("RegistrationName", buyer.name), registeredAs(description, buyer.endpoint, "")),
        ),
      ),
      payment === null
        ? null
        : cac(
            "PaymentMeans",
            cbc("PaymentMeansCode", payment.means),
            isCredit ? cbc("PaymentDueDate", description.dueOn ?? "") : null,
            cbc("PaymentID", payment.reference),
            payment.account === null
              ? null
              : cac(
                  "PayeeFinancialAccount",
                  cbc("ID", payment.account.id),
                  cbc("Name", payment.account.name),
                  cac("FinancialInstitutionBranch", cbc("ID", payment.account.bic)),
                ),
          ),
      ...Array.map(charges, ({ amount, category, name, share }) =>
        cac(
          "AllowanceCharge",
          cbc("ChargeIndicator", "true"),
          cbc("AllowanceChargeReason", name),
          share === null ? null : cbc("MultiplierFactorNumeric", Rate.format(share.rate)),
          money("Amount", amount),
          share === null ? null : money("BaseAmount", share.base),
          categorized("TaxCategory", scheme, { category, rate: Rate.zero }),
        ),
      ),
      cac(
        "TaxTotal",
        money("TaxAmount", Electronic.taxOf(description)),
        ...Array.map(subtotals, (subtotal) =>
          cac(
            "TaxSubtotal",
            money("TaxableAmount", subtotal.taxable),
            money("TaxAmount", subtotal.tax),
            categorized(
              "TaxCategory",
              scheme,
              subtotal,
              cbc("TaxExemptionReasonCode", subtotal.reasonCode),
              cbc("TaxExemptionReason", subtotal.reason),
            ),
          ),
        ),
      ),
      national.totals,
      cac(
        "LegalMonetaryTotal",
        money("LineExtensionAmount", Electronic.netOf(description)),
        money("TaxExclusiveAmount", Electronic.untaxedOf(description)),
        money("TaxInclusiveAmount", Electronic.grossOf(description)),
        Array.isReadonlyArrayEmpty(charges) ? null : money("ChargeTotalAmount", Electronic.chargesOf(description)),
        description.paid === 0 ? null : money("PrepaidAmount", description.paid),
        money("PayableAmount", Electronic.dueOf(description)),
      ),
      ...Array.map(lines, (line, index) =>
        cac(
          isCredit ? "CreditNoteLine" : "InvoiceLine",
          cbc("ID", `${index + 1}`),
          cbc(isCredit ? "CreditedQuantity" : "InvoicedQuantity", `${line.quantity}`, { unitCode: "C62" }),
          money("LineExtensionAmount", line.net),
          line.period === null
            ? null
            : cac("InvoicePeriod", cbc("StartDate", line.period.start), cbc("EndDate", line.period.end)),
          cac(
            "Item",
            cbc("Name", line.name),
            line.code === ""
              ? null
              : cac(
                  "CommodityClassification",
                  cbc("ItemClassificationCode", line.code, { listID: Electronic.listOf(line.code) }),
                ),
            categorized("ClassifiedTaxCategory", scheme, line),
            ...Array.map(line.attributes, ({ name, value }) =>
              cac("AdditionalItemProperty", cbc("Name", name), cbc("Value", value)),
            ),
          ),
          cac("Price", money("PriceAmount", Amount.Amount.make(Math.abs(line.net)))),
        ),
      ),
    ),
  );
};
