/** What a page says of the last attempt to pay, until what it shows is paid. */
import type { Html } from "effect/ui/html";

import type { Unpaid } from "#domain/Payments";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

/**
 * What became of it. The address of the page only says how it stood when the browser came back from the provider, so what
 * wsctl has learnt since counts more.
 */
export const outcomeOf = (said: Unpaid | undefined, { lastFailed }: { readonly lastFailed: boolean }): Unpaid | null =>
  lastFailed ? "failed" : (said ?? null);

/**
 * Says it. Whoever waits is not asked to pay again, but can: not every provider tells of a payment that somebody gave up,
 * and they know it themselves.
 */
export const OutcomeNotice = <M>(
  h: Html.H<M>,
  { billing: { invoice } }: CustomerTexts,
  { again, outcome }: { readonly outcome: Unpaid; readonly again: string },
) =>
  outcome === "failed"
    ? h.p.class("notice notice-bad").children(invoice.failed)
    : h.p
        .class("notice notice-warn")
        .children(invoice.pending, " ", h.a.attr("href", again).children(invoice.payAgain));
