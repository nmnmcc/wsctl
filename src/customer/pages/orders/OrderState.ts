/** How an order stands, for whoever placed it: as long as it waits for its payment, that is what there is to say. */
import type { Html } from "effect/ui/html";

import { InvoiceBadge, OrderCourseBadge } from "#components/Status";
import type { Wording } from "#components/Words";
import type { OrderCourse } from "#domain/OrderCourse";
import type { OrderEntry } from "#domain/Orders";

export const OrderState = <M>(h: Html.H<M>, words: Wording, order: OrderCourse & Pick<OrderEntry, "invoice">) =>
  order.status !== "pending" || order.invoice?.status !== "unpaid"
    ? OrderCourseBadge(h, words, order)
    : InvoiceBadge(h, words, order.invoice);
