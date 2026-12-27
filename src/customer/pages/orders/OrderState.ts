/** How an order stands, for whoever placed it: as long as it waits for its payment, that is what there is to say. */
import type { Html } from "effect/ui/html";

import { HoldBadge, InvoiceBadge, OwnOrderBadge } from "#components/Status";
import type { Wording } from "#components/Words";
import type { OrderEntry } from "#domain/Orders";

export const OrderState = <M>(
  h: Html.H<M>,
  words: Wording,
  { invoice, isUnderWay, status }: Pick<OrderEntry, "invoice" | "isUnderWay" | "status">,
) =>
  status !== "pending" || invoice?.status !== "unpaid"
    ? OwnOrderBadge(h, words, isUnderWay ? "pending" : status)
    : invoice.awaits === null
      ? InvoiceBadge(h, words, invoice.status)
      : HoldBadge(h, words, invoice.awaits);
