/** The change that a service is still to get: with its payment or with the next renewal, and how it is taken back. */
import type { Component } from "effect/ui";
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { BareNotice } from "#components/Show";
import type { Wording } from "#components/Words";
import { isPaying } from "#domain/Hold";
import type { StaffServiceView } from "#domain/Services";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { counted } from "#localization/Counted";
import { changeName } from "#localization/Ordered";

import { InvoiceLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import type { Visit } from "../../Visit.ts";
import { KeepButton } from "./TakingBack.ts";

interface Reads {
  readonly texts: StaffTexts;
  readonly visit: Component.Shared.Value<typeof Visit>;
  readonly words: Wording;
}

const Awaited = <M>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  id: StaffServiceView["id"],
  change: NonNullable<StaffServiceView["awaitedChange"]>,
) => {
  const { billing, frame, sales } = texts;
  const { format, messages } = words;
  const { owed } = change;
  const number = owed.number ?? messages.document.invoice;
  return BareNotice(h, "warn")
    .class("stack")
    .children(
      h.h2(changeName(words, change)),
      h.p(sales.change.waits(format.money(owed.balance), format.day(owed.dueOn))),
      InvoiceLink(h, words, visit, owed),
      h.div.class("actions").children(
        visit.may("billing.change") &&
          !isPaying(owed.hold) &&
          LinkButton(h, {
            label: billing.collecting.title,
            href: StaffRoute.Invoice.href({ params: { id: owed.id }, search: { form: "collect" } }),
          }),
        visit.may("services.change") &&
          KeepButton(h, {
            props: {
              subject: id,
              label: sales.change.keep,
              success: sales.change.withdrawn,
              doubt: { question: sales.change.keep, consequence: frame.consequences.withdrawn(number) },
            },
          }),
      ),
    );
};

const Planned = <M>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  id: StaffServiceView["id"],
  change: NonNullable<StaffServiceView["renewsAs"]>,
) => {
  const { sales } = texts;
  const { format, messages, translate } = words;
  return BareNotice(h, "info")
    .class("stack")
    .children(
      h.h2(messages.common.change.coming(counted(words, translate(change.product.name), change.quantity))),
      h.p(
        sales.change.renewal(format.day(change.from)),
        " · ",
        format.money(change.recurring),
        " · ",
        messages.vocabulary.cycle[change.cycle],
      ),
      !change.isBilled &&
        visit.may("services.change") &&
        KeepButton(h, { props: { subject: id, label: sales.change.keep, success: sales.change.withdrawn } }),
    );
};

/** Only one of them waits, and another one takes its place. */
export const WaitingChange = <M>(
  h: Html.H<M>,
  reads: Reads,
  { awaitedChange, id, renewsAs }: Pick<StaffServiceView, "awaitedChange" | "id" | "renewsAs">,
) =>
  awaitedChange !== null ? Awaited(h, reads, id, awaitedChange) : renewsAs !== null && Planned(h, reads, id, renewsAs);
