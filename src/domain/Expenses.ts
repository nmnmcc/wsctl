/**
 * What the operator itself pays, and what belongs to no customer: servers, licences, domains that were bought, fees. Each is
 * entered on the day that the money went, with the bill of the supplier.
 */
import { Number, Schema } from "effect";

import * as Amount from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { ExpenseFileId, ExpenseId, SupplierFileId, SupplierInvoiceId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { ordering } from "./Page.ts";
import { MoneyWay } from "./Payments.ts";
import { fitting } from "./Problem.ts";
import { AccountNumber } from "./Settings.ts";
import { ofFiles } from "./StoredFile.ts";
import { CurrencyCode, Line, OptionalLine } from "./Text.ts";

/** Tax is a part of what was paid, and goes the same way. A bill can be for nothing but tax, such as one of the customs. */
const isWithin = ({ amount, tax }: { readonly amount: number; readonly tax: number }) =>
  Number.between(tax, { minimum: Math.min(amount, 0), maximum: Math.max(amount, 0) });

/** Something that was paid, as staff enter it. */
export const ExpenseInput = Schema.Struct({
  /** When the money went. */
  paidOn: CalendarDate,
  /** Who got it. */
  supplier: Line.check(Schema.isMaxLength(200)),
  /** What it is for. */
  description: Line.check(Schema.isMaxLength(200)),
  /** The number of the bill, or whatever else stands on the payment. */
  reference: OptionalLine,
  currency: CurrencyCode,
  /** With tax. Negative for what came back. */
  amount: Amount.NotZero,
  /** The tax in it that tax authorities pay back. */
  tax: Amount.Amount,
  /** The account of the books that it belongs to. Without one it is that of all other expenses in the settings. */
  account: Schema.NullOr(AccountNumber),
  /** How it was paid: from what a payment provider holds, by its name, or in another way in the words of the staff. */
  gateway: MoneyWay,
  note: OptionalLine,
  /** The e-invoice of the supplier that it pays, if that came to wsctl. Each can be entered once. */
  supplierInvoiceId: Schema.NullOr(SupplierInvoiceId),
}).check(fitting("tax", "tax_within", isWithin));
export type ExpenseInput = typeof ExpenseInput.Type;

/** One of them in the list. */
export const ExpenseEntry = Schema.Struct({
  id: ExpenseId,
  paidOn: CalendarDate,
  supplier: Schema.String,
  description: Schema.String,
  reference: Schema.String,
  amount: Money,
  tax: Money,
  account: Schema.NullOr(AccountNumber),
  /** How many files there are of it, with those of the e-invoice that it pays. */
  files: Schema.Int,
});
export type ExpenseEntry = typeof ExpenseEntry.Type;

export const ExpenseView = Schema.Struct({
  ...ExpenseEntry.fields,
  files: Schema.Array(ofFiles(ExpenseFileId)),
  /** The name of a payment provider, or another way in the words of the staff. */
  gateway: Schema.String,
  note: Schema.String,
  /** The e-invoice of the supplier that it pays, with its files. */
  supplierInvoice: Schema.NullOr(
    Schema.Struct({ id: SupplierInvoiceId, number: Schema.String, files: Schema.Array(ofFiles(SupplierFileId)) }),
  ),
  /** Whether an accountant has it, so that it stays as it is. */
  isHanded: Schema.Boolean,
});
export type ExpenseView = typeof ExpenseView.Type;

export const ExpenseOrder = ordering({
  traits: { paid: "number", supplier: "text", entered: "age" },
  usual: { by: "paid", isDescending: true },
});

export const ExpenseFilter = Schema.Struct({
  /** Part of the supplier, of what it is for, or of the reference. */
  search: Schema.optionalKey(OptionalLine),
  ...ExpenseOrder.fields,
});
export type ExpenseFilter = typeof ExpenseFilter.Type;
