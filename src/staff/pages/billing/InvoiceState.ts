/** What staff have to know of an invoice first, and how it is to be paid. */
import type { Html } from "effect/ui/html";

import { Status } from "#components/Show";
import { InvoiceBadge } from "#components/Status";
import type { Wording } from "#components/Words";
import type { InvoiceWay, StaffInvoiceEntry } from "#domain/Invoices";
import type { CustomerName } from "#domain/Reference";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { StaffRoute } from "../../routes.ts";

/** What there is to know of an invoice before all else: that its payment is disputed, although it is paid, or how it stands. */
export const InvoiceState = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing }: StaffTexts,
  { isDisputed, ...invoice }: Pick<StaffInvoiceEntry, "dueOn" | "hold" | "isDisputed" | "status">,
) => (isDisputed ? Status(h, "bad", billing.disputes.disputed) : InvoiceBadge(h, words, invoice));

/** Where money is matched that is probably from a customer, beside what they have not paid. */
export const unmatchedOf = ({ id, name }: typeof CustomerName.Type): string =>
  StaffRoute.BankEntries.href({ search: { state: "open", customerId: id, find: name } });

/** How it is to be paid. A card that has expired is said to be. */
export const wayText = (
  words: Wording,
  { billing: { invoices } }: StaffTexts,
  { gateway, method }: InvoiceWay,
): string => {
  if (method === null) return moduleName(gateway, words.naming);
  return method.isEnded ? invoices.ended(method.label) : method.label;
};
