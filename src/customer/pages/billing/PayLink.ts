/** Where an invoice is paid: on its page, with the ways to pay in front of it. */
import { isPaying } from "#domain/Hold";
import type { InvoiceId } from "#domain/Ids";
import type { InvoiceName } from "#domain/Reference";

import { CustomerRoute } from "../../routes.ts";

export const waysToPay = (id: InvoiceId): string =>
  CustomerRoute.Invoice.href({ params: { id }, search: { form: "pay" } });

/** The same for an unpaid invoice that is only mentioned. Nobody pays again while a payment is under way. */
export const payLink = ({ hold, id }: Pick<typeof InvoiceName.Type, "hold" | "id">): string | null =>
  isPaying(hold) ? null : waysToPay(id);
