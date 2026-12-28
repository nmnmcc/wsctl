/** What has to be known of a payment that somebody disputes, wherever that payment is, or whoever has made it. */
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Notice, Status } from "#components/Show";
import type { Wording } from "#components/Words";
import type { OpenDispute } from "#domain/Disputes";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import type { Reader } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";

interface Reads {
  readonly texts: StaffTexts;
  readonly visit: Reader;
  readonly words: Wording;
}

/** Until when it can be answered, or that others decide about it now. */
const standingOf = (
  { texts, words }: Omit<Reads, "visit">,
  { dueBy, state }: Pick<OpenDispute, "dueBy" | "state">,
): string => {
  const { open } = texts.billing.disputes;
  if (state !== "answer") return open.waits;
  return dueBy === null ? open.answerNow : open.answer(words.format.instant(dueBy));
};

const hrefOf = ({ visit }: Pick<Reads, "visit">, { id }: Pick<OpenDispute, "id">) =>
  visit.sees("Dispute") ? StaffRoute.Dispute.href({ params: { id } }) : null;

export const DisputeNotice = <M>(
  h: Html.H<M>,
  reads: Reads,
  dispute: OpenDispute,
  /** Whether it stands in a form that gives money back, which the bank may do as well. The page behind it has the way to it. */
  isPayingBack = false,
) => {
  const { texts, words } = reads;
  const href = hrefOf(reads, dispute);
  return Notice(
    h,
    "bad",
    h.div(
      h.p(h.strong(standingOf(reads, dispute)), " · ", words.format.money(dispute.amount)),
      isPayingBack && h.p.class("small").children(texts.billing.disputes.refundHint),
    ),
    href !== null && !isPayingBack && LinkButton(h, { label: texts.titles.Dispute, href }),
  );
};

/** The same in a row with other states. */
export const DisputeMark = <M>(h: Html.H<M>, reads: Reads, dispute: OpenDispute) => {
  const href = hrefOf(reads, dispute);
  const standing = standingOf(reads, dispute);
  return href === null ? Status(h, "bad", standing) : h.a.class("late").attr("href", href).children(standing);
};
