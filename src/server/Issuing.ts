/** How a document becomes final: it gets its number, and says who issues and who pays it as they are then. */
import { eq } from "drizzle-orm";
import { Array, Effect, Equal, Option, Predicate, Struct } from "effect";

import { type Buyer, contactName } from "#domain/Accounts";
import type { Whereabouts } from "#domain/Address";
import * as CalendarDate from "#domain/CalendarDate";
import type { ContactId } from "#domain/Ids";
import { india, supplyOf } from "#domain/IndianTax";
import type { Language } from "#domain/Language";
import type { Party } from "#domain/Party";
import { chargedFirst } from "#domain/Pursuit";
import { companyCountry, type Settings } from "#domain/Settings";
import type * as Tax from "#domain/Tax";
import { taxNumberFor } from "#domain/TaxNumbers";
import type { CountryCode } from "#domain/Text";

import * as Clearances from "./Clearances.ts";
import * as CustomFields from "./CustomFields.ts";
import { Database, type Failure, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Electronic from "./Electronic.ts";
import type { Invoice } from "./Ledger.ts";
import * as Numbers from "./Numbers.ts";
import { Account, known, Office } from "./Operation.ts";
import { areaName, companyLines, type Placed, postalOf } from "./Places.ts";
import * as Submissions from "./Submissions.ts";
import * as TaxClasses from "./TaxClasses.ts";
import { termsOf } from "./Terms.ts";

/** The operator as a document in a language names them now, which may charge the tax of a country. */
export const sellerOf = (settings: Settings, language: Language, taxedIn: CountryCode | null = null): Party => ({
  name: settings.companyName,
  company: "",
  taxId: taxNumberFor(settings, taxedIn),
  country: companyCountry(settings),
  area: settings.companyAddress?.area ?? "",
  address: companyLines(settings, language),
});

/** The state in which something is supplied, with its number, as a tax invoice of India names it. Empty anywhere else. */
export const supplyPlaceOf = ({ buyer, seller }: Readonly<Record<"buyer" | "seller", Party>>): string =>
  Option.match(supplyOf(seller, buyer), {
    onNone: () => "",
    onSome: ({ number, state }) => `${areaName(india, state)} (${number})`,
  });

/** Whoever pays, at a place that there is. */
export interface Payer extends Omit<Buyer, "address"> {
  readonly address: Placed<Whereabouts> | null;
}

/** Whoever buys, as a document names them now. */
export const buyerOf = ({ address, company, name, taxId }: Buyer): Party => ({
  name,
  company,
  taxId,
  country: address?.country ?? null,
  area: address?.area ?? "",
  address: postalOf(address),
});

/**
 * Who pays for an account, and owes the taxes of their place: its customer, or the
 * contact to whom invoices are written.
 */
export const payerOf = Effect.fn("Issuing.payerOf")(function* ({
  address,
  company,
  name,
  payerId,
  taxId,
}: Payer & { readonly payerId: ContactId | null }): Effect.fn.Return<Payer, Failure, Database> {
  if (Predicate.isNull(payerId)) return { address, company, name, taxId };
  const { read } = yield* Database;
  const contact = yield* known(read.query.contacts.findFirst({ where: { id: payerId } }));
  return { ...Struct.pick(contact, ["address", "company", "taxId"]), name: contactName(contact) };
});

/** Who pays for the account now. */
const payer = Effect.flatMap(Account, ({ customer }) => payerOf(customer));

/** Who sells and who buys, as they are now, in the language of the customer. */
export const parties = Effect.fnUntraced(function* (taxedIn: CountryCode | null) {
  const { settings } = yield* Office;
  const { customer } = yield* Account;
  return { seller: sellerOf(settings, customer.language, taxedIn), buyer: buyerOf(yield* payer) };
});

/** The service whose custom fields a line prints. Setup fees and discounts beside it do not repeat them. */
const serviceOf = ({ kind, serviceId }: Invoice["items"][number]) => (kind === "service" ? serviceId : null);

/**
 * Writes the custom fields that an invoice prints on it and on its lines for
 * services, and the codes of what these sell, as they are now. Like the names
 * of who sells and who buys, they are part of what it says, so that nothing
 * changes it later.
 */
export const fillIn = Effect.fn("Issuing.fillIn")(function* (invoice: Invoice) {
  const writer = yield* Writer;
  const { invoiceItems, invoices } = tables;
  const { ofCustomer, ofService } = yield* CustomFields.printed(
    invoice.customerId,
    Array.filter(Array.dedupe(Array.map(invoice.items, serviceOf)), Predicate.isNotNull),
  );
  if (!Equal.equals(invoice.fields, ofCustomer)) {
    yield* writer.update(invoices).set({ fields: ofCustomer }).where(eq(invoices.id, invoice.id));
  }
  const codeOf = yield* TaxClasses.codes;
  const items = yield* Effect.forEach(
    invoice.items,
    Effect.fnUntraced(function* (item) {
      const serviceId = serviceOf(item);
      const fields = serviceId === null ? [] : ofService(serviceId);
      const code = codeOf(item.taxClassId);
      if (item.code === code && Equal.equals(item.fields, fields)) return item;
      yield* writer.update(invoiceItems).set({ code, fields }).where(eq(invoiceItems.id, item.id));
      return { ...item, code, fields };
    }),
  );
  return { ...invoice, fields: ofCustomer, items } satisfies Invoice;
});

/** What the customer has said of when invoices are charged, and what was agreed with them. */
const charged = Effect.gen(function* () {
  const { customer } = yield* Account;
  return { ...customer, ...(yield* termsOf(customer)) };
});

/**
 * Asks for the payment of a proforma, which becomes an invoice when it is paid. An invoice that could not be described
 * for its account is refused now, and not when the money has come.
 */
export const propose = Effect.fn("Issuing.propose")(function* (invoice: Invoice, policy: Tax.Policy) {
  const writer = yield* Writer;
  const { settings, today } = yield* Office;
  const number = yield* Numbers.take("proforma");
  const dueOn = CalendarDate.max(invoice.dueOn, today);
  const paying = yield* payer;
  const filled = yield* fillIn(invoice);
  yield* Electronic.ofInvoice(filled, policy, paying, Electronic.invoiceOf(filled, { number, issuedOn: today, dueOn }));
  yield* writer
    .update(tables.invoices)
    .set({
      seller: sellerOf(settings, invoice.language, policy.taxedIn),
      buyer: buyerOf(paying),
      number,
      proforma: number,
      status: "unpaid",
      issuedOn: today,
      dueOn,
      chargeOn: chargedFirst({ dueOn, issuedOn: today }, settings, yield* charged),
    })
    .where(eq(tables.invoices.id, invoice.id));
  return number;
});

/** Makes a draft or a proforma an invoice of today, which nothing changes any more, with its description. */
export const issue = Effect.fn("Issuing.issue")(function* (invoice: Invoice, policy: Tax.Policy) {
  const writer = yield* Writer;
  const { settings, today } = yield* Office;
  const number = yield* Numbers.take("invoice");
  const due = CalendarDate.max(invoice.dueOn, today);
  const paying = yield* payer;
  const filled = yield* fillIn(invoice);
  const document = Electronic.invoiceOf(filled, { number, issuedOn: today, dueOn: due });
  const electronic = yield* Electronic.ofInvoice(filled, policy, paying, document);
  yield* writer
    .update(tables.invoices)
    .set({
      seller: sellerOf(settings, invoice.language, policy.taxedIn),
      buyer: buyerOf(paying),
      number,
      status: "unpaid",
      issuedOn: today,
      dueOn: due,
      chargeOn: chargedFirst({ dueOn: due, issuedOn: today }, settings, yield* charged),
      dueAsIssued: due,
      electronic,
      // What an earlier system has only asked for is an invoice of this one.
      past: null,
    })
    .where(eq(tables.invoices.id, invoice.id));
  const isHeld = yield* Clearances.order(filled, policy, paying, document, null);
  yield* Electronic.orderDelivery(electronic, invoice.id, null, isHeld);
  yield* Submissions.order(invoice.id, null);
  return number;
});
