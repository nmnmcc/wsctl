/** A change that was ordered for a service and waits for its payment, with the ways to pay for it and to take it back. */
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Notice } from "#components/Show";
import type { Wording } from "#components/Words";
import { isPaying } from "#domain/Hold";
import type { OwnServiceView } from "#domain/Services";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { changeName } from "#localization/Ordered";

import { CustomerRoute } from "../../routes.ts";
import { payLink } from "../billing/PayLink.ts";
import { CancelButton } from "../orders/GetOrder.ts";
import type { ServiceRights } from "./Rights.ts";

export const AwaitedChange = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing, orders, services }: CustomerTexts,
  { may }: Pick<ServiceRights, "may">,
  change: NonNullable<OwnServiceView["awaitedChange"]>,
  /** Whether nothing else on the page is to be done first. */
  isFirst: boolean,
) => {
  const { isCancellable, order, owed } = change;
  const isPayable = owed !== null && !isPaying(owed.hold);
  // The order has all that is left to do for it.
  const href = may("orders")
    ? CustomerRoute.Order.href({ params: { id: order.id } })
    : isPayable
      ? payLink(owed.id)
      : null;
  return Notice(
    h,
    "warn",
    h.div(h.p(h.strong(changeName(words, change))), h.p.class("small").children(services.plan.oncePaid)),
    href !== null &&
      LinkButton(h, {
        label: isPayable ? billing.invoice.payAmount(words.format.money(owed.balance)) : orders.title(order.number),
        href,
        ...(isFirst ? { look: "main" as const } : {}),
      }),
    isCancellable &&
      may("orders") &&
      CancelButton(h, {
        props: {
          subject: order.id,
          label: orders.cancel,
          success: orders.cancelled,
          doubt: { question: orders.cancel, consequence: orders.withInvoice },
        },
      }),
  );
};
