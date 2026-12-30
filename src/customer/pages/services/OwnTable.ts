/** The websites and services of the customer: each with its plan, how it does, and the way into its panel. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { Breaking, Day, type Nothing } from "#components/Show";
import { CertificateBadge, OwnServiceBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import { mayAccess } from "#domain/Access";
import type { OwnServiceEntry } from "#domain/Services";
import type { CustomerVisit } from "#domain/Site";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { counted } from "#localization/Counted";

import { priceName, Prices, spaceIn } from "../products/Cells.ts";
import { hrefOf } from "./Address.ts";
import { OpenPanel } from "./OpenPanel.ts";

export const OwnTable = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: CustomerTexts,
  visit: Pick<CustomerVisit, "session" | "site">,
  entries: ReadonlyArray<OwnServiceEntry>,
  empty: Nothing,
) => {
  const { home: own, services } = texts;
  const { format, translate } = words;
  /** Whoever only sees the services has no way into their panels. */
  const { session } = visit;
  const maySignIn = session !== null && mayAccess(session, "services.access");
  const mayChange = session !== null && mayAccess(session, "services.change");
  const product = ({ product: name, quantity }: Pick<OwnServiceEntry, "product" | "quantity">) =>
    counted(words, translate(name), quantity);

  const certificate = ({ certificate: shown }: OwnServiceEntry) =>
    shown === null
      ? null
      : shown.state === "valid" && shown.validUntil !== null
        ? Day(h, words, format.dayOf(shown.validUntil))
        : CertificateBadge(h, words, shown.state);

  return Table(h, words, {
    rows: entries,
    key: ({ id }) => id,
    empty,
    columns: [
      {
        name: Array.every(entries, ({ isWebsite }) => isWebsite) ? own.website : own.product,
        cell: (entry) =>
          h.a
            .attr("href", hrefOf(entry))
            .children(entry.domain === null ? product(entry) : Breaking(h, format.host(entry.domain))),
      },
      {
        name: own.plan,
        cell: (entry) =>
          format.list([...(entry.domain === null ? [] : [product(entry)]), ...Array.map(entry.addons, product)]),
      },
      { name: own.space, cell: ({ space }) => spaceIn(words, texts, space) },
      { name: own.certificate, cell: certificate },
      {
        name: own.renewal,
        cell: (entry) => {
          const { cancellation, lastDay, nextDue } = entry;
          if (cancellation !== null) return own.endsOn(format.day(cancellation.endsOn));
          if (lastDay === null) return nextDue !== null && Day(h, words, nextDue);
          return h.div.children(
            own.endsOn(format.day(lastDay.day)),
            lastDay.hasOtherPlans &&
              mayChange &&
              h.div.children(h.a.attr("href", hrefOf(entry, "plan")).children(services.pieces.changePlan)),
          );
        },
      },
      { name: services.list.status, cell: (entry) => OwnServiceBadge(h, words, entry) },
      {
        name: priceName(texts, visit),
        cell: (entry) => Prices(h, words, texts, entry),
        isNumber: true,
      },
      {
        name: null,
        room: 10,
        cell: (entry) =>
          entry.signsIn &&
          maySignIn &&
          OpenPanel(h, {
            key: entry.id,
            props: {
              entrance: { id: entry.id },
              to: null,
              label: services.panel.open,
              look: "text",
              object: entry.domain === null ? product(entry) : format.host(entry.domain),
            },
          }),
      },
    ],
  });
};
