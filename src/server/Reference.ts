/** What the lists and views read of the records that others belong to. */
import { sql } from "drizzle-orm";
import { Struct } from "effect";

import type { Amount } from "#domain/Amount";
import { type Agreed, due, type Terms } from "#domain/Discount";
import type { OpenDispute } from "#domain/Disputes";
import { type HoldKind, isPaying } from "#domain/Hold";
import type { BankAccountId } from "#domain/Ids";
import type { Currency, Money } from "#domain/Money";
import * as Rate from "#domain/Rate";
import type { CustomerName, InvoiceMention, InvoiceName, ProductName, ServiceName } from "#domain/Reference";
import type { CustomItem } from "#domain/Services";
import * as Tax from "#domain/Tax";
import type { Taxation, Taxed } from "#domain/TaxRules";
import { holds } from "#domain/Terms";
import type { Translated } from "#domain/Translated";

import type * as tables from "./database/schema/index.ts";

/** A customer by name. */
export const ofName = {
  columns: { id: true, name: true },
} as const;

/** What the logs and the search say of a time that wsctl has failed. */
export const ofMistake = {
  columns: { id: true, trace: true, method: true, path: true, device: true, createdAt: true },
  with: { customer: ofName },
} as const;

/** The same with the currency of all amounts in the account. */
export const ofCustomer = {
  ...ofName,
  with: { money: { columns: { code: true, decimals: true } } },
} as const;

/** A customer with everything that decides what they pay for what was agreed. */
export const ofPayer = {
  ...ofCustomer,
  columns: {
    ...ofCustomer.columns,
    address: true,
    taxExempt: true,
    taxId: true,
    confirmedTaxId: true,
  },
  with: { ...ofCustomer.with, group: { columns: { discount: true, taxExempt: true } } },
} as const;

export interface Payer extends Pick<typeof CustomerName.Type, "id" | "name">, Taxed {
  readonly money: Currency;
  readonly group: (Pick<Taxed, "taxExempt"> & { readonly discount: Rate.Rate }) | null;
}

/** Who pays, and how what was agreed becomes what they pay now. */
export const payerFrom = ({ group, id, money: currency, name, ...taxed }: Payer, taxation: Taxation) => {
  const policy = taxation.policyFor({ ...taxed, taxExempt: holds("taxExempt", taxed, group) });
  const relief = taxation.reliefFor(policy);
  const terms: Terms = { discount: group?.discount ?? Rate.zero, relief };
  /** What an invoice for all of it will come to, with its taxes. */
  const total = (lines: ReadonlyArray<Tax.Line>): Money => Tax.expected(policy, lines, currency);
  const dueOf = (agreed: Agreed, what: Tax.Taxable) => due(agreed, terms, what);
  return {
    customer: { id, name },
    money: (amount: Amount): Money => ({ amount, currency }),
    due: (agreed: Agreed, what: Tax.Taxable): Money => ({ amount: dueOf(agreed, what), currency }),
    /** Both as customers read them in their own account: what they pay in the end, with the taxes. */
    whole: {
      money: (amount: Amount, what: Tax.Taxable): Money => total([{ ...what, amount }]),
      due: (agreed: Agreed, what: Tax.Taxable): Money => total([{ ...what, amount: dueOf(agreed, what) }]),
    },
    dueOf,
    total,
  };
};

export const ofInvoice = {
  columns: { id: true, number: true, status: true, dueOn: true },
  extras: { hold: ({ hold }: typeof tables.invoices) => sql<HoldKind | null>`${hold} ->> '_tag'` },
} as const;
/** Disputes that are not over, the one that has to be answered first before the others. */
export const ofDispute = {
  columns: { id: true as const, amount: true as const, state: true as const, dueBy: true as const },
  where: { state: { in: ["answer" as const, "waits" as const] } },
  orderBy: { dueBy: "asc" as const, id: "asc" as const },
};

/** The first of them, which are about a payment in some currency. */
export const disputeAmong = (
  [first]: ReadonlyArray<Pick<typeof tables.disputes.$inferSelect, "amount" | "dueBy" | "id" | "state">>,
  currency: Currency,
): OpenDispute | null => (first === undefined ? null : { ...first, amount: { amount: first.amount, currency } });

export const ofOrder = { columns: { id: true, number: true } } as const;
export const ofTicket = { columns: { id: true, number: true, subject: true } } as const;
export const ofProduct = { columns: { id: true, name: true } } as const;

/** A service by what it is and the domain that it is for. */
export const ofService = { columns: { id: true, domain: true, custom: true }, with: { product: ofProduct } } as const;

interface Item {
  readonly custom: CustomItem | null;
  readonly product: Pick<typeof ProductName.Type, "name"> | null;
}

/** What a service is taxed as: what its product is, or as staff have written it. */
export const itemTaxable = ({
  custom,
  product,
}: {
  readonly custom: CustomItem | null;
  readonly product: Tax.Taxable | null;
}): Tax.Taxable => Struct.pick(custom ?? product ?? { taxable: true, taxClassId: null }, ["taxable", "taxClassId"]);

/** What a service is called. It is one of the products or something else, and the database sees to that. */
export const itemName = ({ custom, product }: Item): Translated => (custom ?? product)?.name ?? {};

export const serviceName = ({
  custom,
  domain,
  id,
  product,
}: Item & Pick<typeof ServiceName.Type, "domain" | "id">): typeof ServiceName.Type => ({
  id,
  domain,
  product: itemName({ custom, product }),
});

interface BankAccountName {
  readonly id: BankAccountId;
  readonly name: string;
  readonly number: string;
}

/** An account of the operator at a bank, by its name there or else by its number. */
export const bankAccountOf = ({ id, name, number }: BankAccountName) => ({
  id,
  name: name === "" ? number : name,
});

type Known = Pick<typeof tables.invoices.$inferSelect, "dueOn" | "hold" | "id" | "number" | "status">;

/** What an invoice is called, of all that is known of it. */
export const invoiceName = ({
  dueOn,
  hold,
  id,
  number,
  status,
}: Pick<
  typeof tables.invoices.$inferSelect,
  "dueOn" | "hold" | "id" | "number" | "status"
>): typeof InvoiceName.Type => ({
  id,
  number,
  status,
  dueOn,
  hold: hold?._tag ?? null,
});

/** The same for whoever sees what the invoice bills, and perhaps no invoices. */
export const invoiceMention = ({ hold, ...invoice }: typeof InvoiceName.Type): typeof InvoiceMention.Type => ({
  ...invoice,
  hold: isPaying(hold) ? hold : null,
});

/** The name of one that is only raised if there is something to pay. */
export const raisedName = (invoice: Known | null | undefined): typeof InvoiceName.Type | null =>
  invoice === null || invoice === undefined ? null : invoiceName(invoice);
