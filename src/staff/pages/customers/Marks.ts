/** What one has to know of a customer before all else: whether the account is in use, what is owed, and how to reach them. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { Copyable } from "#components/Copyable";
import { Status } from "#components/Show";
import { CustomerBadge, lateText } from "#components/Status";
import type { Wording } from "#components/Words";
import type { CustomerView } from "#domain/Accounts";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { GroupTag, type Reader } from "../../Links.ts";
import { DisputeMark } from "../billing/Disputed.ts";

/** The state of the account, what is owed, which payments are disputed, and what group they are in. */
export const Marks = <M>(
  h: Html.H<M>,
  reads: { readonly texts: StaffTexts; readonly visit: Reader; readonly words: Wording },
  { group, money, status }: Pick<typeof CustomerView.Type, "group" | "money" | "status">,
) => {
  const { texts, words } = reads;
  const { format } = words;
  const since = money?.overdueSince ?? null;
  return h.span
    .class("row")
    .children(
      CustomerBadge(h, words, status),
      since !== null && Status(h, "bad", lateText(words, since)),
      money !== undefined &&
        money.unpaid.amount > 0 &&
        Status(h, since === null ? "warn" : "bad", texts.customers.marks.owed(format.money(money.unpaid))),
      ...Array.map(money?.disputes ?? [], (dispute) => DisputeMark(h, reads, dispute).key(dispute.id)),
      group !== null && GroupTag(h, group),
    );
};

/** The address and the number, which write to the customer and call them. */
export const Ways = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { email, phone }: Pick<typeof CustomerView.Type, "email" | "phone">,
  /** Tells it from another one on the same page. */
  key = "email",
) =>
  h.div
    .class("row")
    .children(
      Copyable(h, { key, props: { text: email, isName: true, href: `mailto:${email}` } }),
      phone !== null && h.a.attr("href", `tel:${phone}`).children(format.phone(phone)),
    );
