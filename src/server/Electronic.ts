/**
 * The electronic invoices of the operator: the description of each document, made when it is issued from the rules of
 * the operator and from what the account receives, and the files that are written from it.
 */
import { Array, Effect, Option, Predicate, Result, String } from "effect";

import { accountName, type Buyer } from "#domain/Accounts";
import type { Whereabouts } from "#domain/Address";
import * as Amount from "#domain/Amount";
import { addDays, type CalendarDate } from "#domain/CalendarDate";
import type { Printed } from "#domain/CustomFields";
import {
  type BuyerSource,
  describe,
  type Description,
  type Format,
  isReceived,
  postalOf,
  receivesAsUsual,
  type Receiving,
  type SellerSource,
  type Source,
  type Syntax,
  variantOf,
} from "#domain/Electronic";
import { Refused } from "#domain/Errors";
import type { CorrectionId, InvoiceId, PayoutId } from "#domain/Ids";
import { usualDecimals } from "#domain/Money";
import { areaOf } from "#domain/Places";
import type { Settings } from "#domain/Settings";
import type * as Tax from "#domain/Tax";
import { taxNumberFor } from "#domain/TaxNumbers";
import type { CountryCode } from "#domain/Text";
import type { BillKind } from "#domain/Vocabulary";
import { printedText, shownText } from "#localization/Shown";
import { shown } from "#localization/Sums";

import { Database, Writer } from "./database/Database.ts";
import { deliveries, deliverySteps } from "./database/schema/index.ts";
import { cii } from "./documents/Cii.ts";
import { ubl } from "./documents/Ubl.ts";
import * as Exchanges from "./Exchanges.ts";
import { deliver } from "./Jobs.ts";
import type { Invoice } from "./Ledger.ts";
import { Account, first, known, Office } from "./Operation.ts";
import * as OwnAccount from "./OwnAccount.ts";
import { currencies, placeOf } from "./Places.ts";
import { Registry } from "./plugins/Registry.ts";
import { wordingFor } from "./Wording.ts";

/** What an account receives of its documents: what it chose, or else what the operator sends everyone. */
export const formatOf = (receiving: Receiving, { invoiceFormat }: Pick<Settings, "invoiceFormat">): Format =>
  receiving.format ?? invoiceFormat;

const nothingElse = { locality: "", district: "", postcode: "", sortingCode: "", lines: [] };

/** An address as a document has it, with its area by its name as in its lines. No more than the country may be known. */
const placed = (where: Whereabouts) => {
  const address = { ...nothingElse, ...where };
  return postalOf({ ...address, area: areaOf(address, placeOf(address.country)) });
};

export const sellerOf = (settings: Settings): SellerSource => ({
  name: settings.companyName,
  taxId: settings.companyTaxId,
  registration: settings.companyRegistration,
  address: settings.companyAddress === null ? null : placed(settings.companyAddress),
  contact: { name: settings.invoiceContact, phone: settings.companyPhone ?? "", email: settings.companyEmail ?? "" },
  peppolId: settings.peppolId,
});

const buyerOf = ({ address, taxId, ...buyer }: Buyer, email: string, receiving: Receiving): BuyerSource => ({
  name: accountName(buyer),
  taxId,
  address: address === null ? null : placed(address),
  email,
  peppolId: receiving.peppolId,
  leitwegId: receiving.leitwegId,
  reference: receiving.reference,
});

/** A line as a document has it, with the days that it pays for, up to the end. */
export interface Line extends Tax.Line {
  readonly description: string;
  /** The code of its tax class, as the document has it. */
  readonly code: string;
  readonly fields: ReadonlyArray<Printed>;
  readonly period: { readonly start: CalendarDate; readonly end: CalendarDate } | null;
}

/** The days that an item of an invoice pays for, if it says. */
export const periodOf = ({
  periodEnd,
  periodStart,
}: Pick<Invoice["items"][number], "periodEnd" | "periodStart">): Line["period"] =>
  periodStart === null || periodEnd === null ? null : { start: periodStart, end: periodEnd };

/** What a document says beyond the invoice that it is, or that it corrects. */
export interface Document extends Pick<Source, "dueOn" | "issuedOn" | "note" | "number" | "paid" | "preceding"> {
  readonly id: CorrectionId | InvoiceId;
  readonly kind: BillKind;
  readonly lines: ReadonlyArray<Line>;
  readonly totals: Tax.Totals;
}

/** The invoice whose taxes, language, way to pay and fields of the customer a document has. */
type Billed = Pick<Invoice, "fields" | "gateway" | "groupsLines" | "language" | "purchaseOrder" | "seller">;

/** The way by which an invoice is paid, and the account of the operator for transfers. */
export const paymentOf = Effect.fnUntraced(function* (invoice: Pick<Billed, "gateway">) {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const gateway = invoice.gateway ?? customer.gateway;
  return {
    // A way whose plugin is gone is named by nothing that the standard knows.
    means: gateway === null ? null : ((yield* Registry).gateway.get(gateway)?.nature.means ?? null),
    account: (yield* OwnAccount.receiving(gateway)) ?? (yield* OwnAccount.paying(settings)),
  };
});

/** What an invoice says that is issued now. What it holds already, as a proforma that was paid does, was paid before. */
export const invoiceOf = (invoice: Invoice, issued: Pick<Document, "dueOn" | "issuedOn" | "number">): Document => ({
  ...issued,
  id: invoice.id,
  kind: "invoice",
  note: invoice.notes,
  preceding: null,
  lines: Array.map(
    Array.filter(invoice.items, ({ correctionId }) => Predicate.isNull(correctionId)),
    (item) => ({ ...item, period: periodOf(item) }),
  ),
  totals: invoice,
  paid: Amount.max(Amount.zero, Amount.min(invoice.total, Amount.sum(invoice.paid, invoice.credit))),
});

/** What the currency of the account is worth in the one of the country where the taxes are owed, if that is another. */
const exchangeFor = Effect.fnUntraced(function* (country: CountryCode) {
  const { currency } = yield* Account;
  const own = currencies[country];
  if (own === undefined || own === currency.code) return null;
  const { rate } = yield* Exchanges.of(currency.code, own);
  return { currency: own, decimals: usualDecimals(own), rate };
});

/**
 * The description of a document, or the rule that it would break. For an account that receives the PDF alone, there is
 * none then, and nothing is refused: its customer never wanted one.
 */
const described = Effect.fnUntraced(function* (
  format: Format,
  invoice: Billed,
  policy: Tax.Policy,
  payer: Buyer,
  document: Document,
) {
  const { currency, customer } = yield* Account;
  const { settings } = yield* Office;
  const wording = yield* wordingFor(
    { language: invoice.language, region: payer.address?.country ?? null, timeZone: null },
    settings,
  );
  const country = settings.companyAddress?.country ?? null;
  const variant = variantOf(format, country, payer.address?.country ?? null);
  // BR-111-GST-SG wants a reason for each credit note. What is paid back may have none.
  const isUnexplained = variant === "sg" && document.kind === "credit_note" && document.note === "";
  const source: Source = {
    ...document,
    format,
    // The standard has no place for what else is known of a buyer, and Peppol takes a single note.
    note: Array.join(
      Array.filter(
        [
          isUnexplained ? wording.messages.document.refunded : document.note,
          ...Array.map(invoice.fields, (field) => printedText(wording, field)),
        ],
        String.isNonEmpty,
      ),
      "\n",
    ),
    currency: { code: currency.code, decimals: currency.decimals },
    exchange: variant === null || country === null ? null : yield* exchangeFor(country),
    purchaseOrder: invoice.purchaseOrder,
    seller: { ...sellerOf(settings), taxId: taxNumberFor(settings, policy.taxedIn) },
    buyer: buyerOf(payer, customer.email, customer.receiving),
    payment: yield* paymentOf(invoice),
    policy,
    translate: wording.translate,
    untaxed: { category: settings.untaxedCategory, reason: wording.translate(settings.untaxedReason) },
    lines: Array.map(shown(invoice, document.lines, wording), ({ fields, ...line }) => ({
      ...line,
      attributes: Array.map(fields, ({ name, value }) => ({
        name: wording.translate(name),
        value: shownText(wording, value),
      })),
    })),
  };
  return yield* Result.match(describe(source), {
    onFailure: (rule) => (format === "pdf" ? Effect.succeed(null) : Effect.fail(new Refused({ rule }))),
    onSuccess: Effect.succeed,
  });
});

/** The description of an invoice that is issued now, if it can have one. It is refused if it would break a rule. */
export const ofInvoice = Effect.fn("Electronic.ofInvoice")(function* (
  invoice: Invoice,
  policy: Tax.Policy,
  payer: Buyer,
  document: Document,
) {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  return yield* described(formatOf(customer.receiving, settings), invoice, policy, payer, document);
});

/**
 * The description of a credit note or a debit note, if its invoice has one. It names the parties as the invoice does,
 * as its document does, and is refused if it would break a rule as it stands today.
 */
export const ofCorrection = Effect.fn("Electronic.ofCorrection")(function* (
  invoice: Invoice,
  policy: Tax.Policy,
  payer: Buyer,
  document: Document,
) {
  const { electronic } = invoice;
  if (electronic === null) return null;
  const description = yield* described(electronic.format, invoice, policy, payer, document);
  if (description === null) return null;
  return {
    ...description,
    seller: electronic.seller,
    buyer: electronic.buyer,
    buyerReference: electronic.buyerReference,
    exchange: electronic.exchange ?? description.exchange,
  } satisfies Description;
});

/** What such an invoice says of the commission that it is about. */
interface SelfBilled {
  readonly payoutId: PayoutId;
  readonly number: string;
  /** The affiliate, by the number under which tax authorities know them. */
  readonly supplier: Buyer;
  readonly taxes: Tax.Policy;
  readonly totals: Tax.Totals;
  /** The first and the last day on which it was earned. */
  readonly days: { readonly start: CalendarDate; readonly end: CalendarDate };
}

/**
 * The description of an invoice that the operator writes in the place of an affiliate, who gets it within the PDF if the
 * account receives e-invoices in any way. Nothing is refused for it, as the document says everything without it too.
 */
export const ofSelfBilling = Effect.fn("Electronic.ofSelfBilling")(function* ({
  days,
  number,
  payoutId,
  supplier,
  taxes: policy,
  totals,
}: SelfBilled) {
  const { currency, customer } = yield* Account;
  const { settings, today } = yield* Office;
  if (!isReceived(formatOf(customer.receiving, settings))) return null;
  const { messages, translate } = yield* wordingFor(
    { language: customer.language, region: supplier.address?.country ?? null, timeZone: null },
    settings,
  );
  const { document } = messages;
  const { contact, ...recipient } = sellerOf(settings);
  const { email, name, ...own } = buyerOf(supplier, customer.email, receivesAsUsual);
  const description = describe({
    id: payoutId,
    format: "facturx",
    kind: "self_billing",
    number,
    issuedOn: today,
    dueOn: null,
    note: "",
    preceding: null,
    currency: { code: currency.code, decimals: currency.decimals },
    exchange: null,
    purchaseOrder: "",
    seller: { ...own, name, registration: "", contact: { name: supplier.name, phone: "", email } },
    buyer: { ...recipient, email: contact.email, peppolId: null, leitwegId: null, reference: "" },
    payment: { means: null, account: null },
    policy,
    translate,
    untaxed: { category: "E", reason: document.untaxedSupply },
    lines: [
      {
        description: document.commission,
        amount: totals.subtotal,
        taxable: true,
        taxClassId: null,
        code: "",
        attributes: [],
        period: { start: days.start, end: addDays(days.end, 1) },
      },
    ],
    totals,
    paid: totals.total,
  });
  return Option.getOrNull(
    Option.filter(
      Result.getSuccess(description),
      // BR-AE-02: whoever owes the tax of a supplier abroad is named by a number of their own.
      ({ buyer }) => !policy.reverseCharge || buyer.vatId !== "",
    ),
  );
});

/** A description as a file of a syntax, and what it is called. */
export const fileOf = (description: Description, syntax: Syntax, name: string) => ({
  name: `${name}.xml`,
  type: "application/xml",
  content: new TextEncoder().encode(syntax === "ubl" ? ubl(description) : cii(description)),
});

/**
 * Has a document delivered through Peppol if it is described for that, in the transaction that issues it. One that its
 * customer may not have yet waits for a national system, after which `startDelivery` sends it.
 */
export const orderDelivery = Effect.fn("Electronic.orderDelivery")(function* (
  description: Description | null,
  invoiceId: InvoiceId,
  correctionId: CorrectionId | null,
  isHeld: boolean,
) {
  if (description?.format !== "peppol") return;
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { id } = yield* known(
    first(
      writer.insert(deliveries).values({ invoiceId, correctionId, state: "waiting" }).returning({ id: deliveries.id }),
    ),
  );
  yield* writer.insert(deliverySteps).values({ deliveryId: id, state: "waiting", detail: null, at: now });
  if (!isHeld) yield* deliver(id, invoiceId);
});

/** Sends a document through Peppol that has waited, if it is to go there. */
export const startDelivery = Effect.fn("Electronic.startDelivery")(function* (
  invoiceId: InvoiceId,
  correctionId: CorrectionId | null,
) {
  const { read } = yield* Database;
  const waiting = yield* read.query.deliveries.findMany({
    where: { invoiceId, correctionId: correctionId ?? { isNull: true }, state: "waiting" },
    columns: { id: true },
  });
  yield* Effect.forEach(waiting, ({ id }) => deliver(id, invoiceId), { discard: true });
});
