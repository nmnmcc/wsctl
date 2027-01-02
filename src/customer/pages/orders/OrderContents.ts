/** What is in an order, how each part of it stands, and what it costs. */
import { Array, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { Html } from "effect/ui/html";

import type { Doubt } from "#components/Doubt";
import { Part } from "#components/Record";
import { Status } from "#components/Show";
import { OwnDomainBadge, OwnServiceBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import type { OwnInvoiceView } from "#domain/Invoices";
import type { OrderContent, OrderView } from "#domain/Orders";
import type { ContactPermission } from "#domain/Vocabulary";
import { isLocked } from "#domain/Whois";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { contentName } from "#localization/Ordered";
import { sumsOf } from "#localization/Sums";

import { CustomerRoute } from "../../routes.ts";
import { RegistryRecord } from "../store/TransferChecks.ts";

/** The registries of so many domains are asked while somebody looks at an order, as they bear no more. */
const mostAsked = 10;

/** Everything in an order alike: what it is, what it is for, and how that stands. */
const thingsIn = ({ change, domains, renewals, renewalsForOthers, renewedServices, services }: OrderView) => [
  ...Array.map(services, ({ billed, cycle, domain, id, product, quantity, status }) => ({
    id,
    content: { _tag: "Service", product, quantity } satisfies OrderContent,
    of: { _tag: "Service", id, domain, cycle, status } as const,
    billed,
  })),
  ...Array.map(domains, ({ billed, id, kind, lacksCode, name, status, years }) => ({
    id,
    content: { _tag: "Domain", kind, years } satisfies OrderContent,
    of: { _tag: "Domain", id, name, status, lacksCode, isToMove: kind === "transfer" && status === "pending" } as const,
    billed,
  })),
  ...(change === null
    ? []
    : [
        {
          id: change.service.id,
          content: { _tag: "Change", from: change.from, to: change.to } satisfies OrderContent,
          of: { _tag: "Change", ...change.service, cycle: change.to.cycle, isMade: change.isMade } as const,
          billed: change.billed,
        },
      ]),
  ...Array.map(renewedServices, ({ billed, domain, id, product }) => ({
    id,
    content: { _tag: "ServiceRenewal", product } satisfies OrderContent,
    of: { _tag: "Service", id, domain, cycle: null, status: null } as const,
    billed,
  })),
  ...Array.map(renewals, ({ billed, id, name }) => ({
    id,
    content: { _tag: "DomainRenewal" } satisfies OrderContent,
    of: { _tag: "Domain", id, name, status: null, lacksCode: false, isToMove: false } as const,
    billed,
  })),
  ...Array.map(renewalsForOthers, ({ billed, id, isMade, name }) => ({
    id,
    content: { _tag: "DomainRenewal" } satisfies OrderContent,
    of: { _tag: "Other", name, isMade } as const,
    billed,
  })),
];

/** What everything in an order is called, each with what it is for. */
const namesIn = (words: Wording, order: OrderView): ReadonlyArray<string> =>
  Array.map(thingsIn(order), ({ content, of }) => {
    const name = contentName(words, content);
    const host = of._tag === "Domain" || of._tag === "Other" ? of.name : of.domain;
    return host === null ? name : `${words.format.host(host)} · ${name}`;
  });

/** What somebody is asked who cancels an order. It names all that goes, as one page may be about a part of it alone. */
export const cancelling = (words: Wording, { orders: own }: CustomerTexts, order: OrderView): Doubt => ({
  question: words.messages.common.about(own.cancel, order.number),
  items: namesIn(words, order),
  consequence: own.withInvoice,
});

export const OrderContents = <M>(
  h: Html.H<M>,
  words: Wording,
  { orders: own, store }: CustomerTexts,
  order: OrderView,
  /** What says more of the taxes, for whoever may see it. */
  invoice: OwnInvoiceView | null,
  may: (needed: ContactPermission) => boolean,
) => {
  const { format } = words;
  const { document, registry, vocabulary } = words.messages;
  const { locked } = registry.whois.movable;
  const things = thingsIn(order);
  const toMove = Array.take(
    Array.flatMap(things, ({ of }) => (of._tag === "Domain" && of.isToMove ? [of.id] : [])),
    mostAsked,
  );
  const discount = Amount.sumAll(Array.map(things, ({ billed }) => billed?.discount.amount ?? Amount.zero));
  const linked = (name: string, permission: ContactPermission, href: string) =>
    may(permission) ? h.a.attr("href", href).children(name) : h.span(name);
  return Part(
    h,
    { title: own.contents },
    Table(h, words, {
      rows: things,
      key: ({ content, id }) => `${content._tag} ${id}`,
      empty: { add: null },
      columns: [
        {
          name: store.year.item,
          cell: ({ content, of }) => {
            const name = contentName(words, content);
            if (of._tag === "Other") {
              return h.div.children(h.span(format.host(of.name)), h.p.class("small faint").children(name));
            }
            const [thing, about] =
              of._tag === "Domain"
                ? [
                    linked(format.host(of.name), "domains", CustomerRoute.Domain.href({ params: { name: of.name } })),
                    name,
                  ]
                : [
                    linked(name, "services", CustomerRoute.Service.href({ params: { id: of.id } })),
                    of.domain === null ? null : format.host(of.domain),
                  ];
            return h.div.children(thing, about !== null && h.p.class("small faint").children(about));
          },
        },
        {
          name: own.cycle,
          cell: ({ billed, of }) =>
            billed !== null && billed.period !== null
              ? format.period(billed.period)
              : // That something is free says nothing of how long one has it.
                of._tag === "Domain" || of._tag === "Other" || of.cycle === null || of.cycle === "free"
                ? null
                : vocabulary.cycle[of.cycle],
        },
        {
          name: own.part,
          cell: ({ of }) => {
            if (of._tag === "Change" || of._tag === "Other") {
              return Status(h, of.isMade ? "good" : "quiet", of.isMade ? own.made : own.unmade);
            }
            if (of.status === null) return null;
            const waitsUntil = of.status === "pending" ? order.waitsUntil : null;
            if (of._tag !== "Domain") return OwnServiceBadge(h, words, { status: of.status, waitsUntil });
            const state = of.lacksCode
              ? Status(h, "warn", words.messages.rule.auth_code_required)
              : OwnDomainBadge(h, words, { status: of.status, waitsUntil });
            return Array.contains(toMove, of.id)
              ? RegistryRecord(h, {
                  key: of.id,
                  props: { name: of.name },
                  view: (found) =>
                    h.div
                      .class("stack")
                      .children(
                        state,
                        Option.exists(AsyncResult.value(found), (record) => isLocked(record, words.today)) &&
                          Status(h, "warn", locked),
                      ),
                })
              : state;
          },
        },
        {
          name: document.amount,
          isNumber: true,
          cell: ({ billed }) => billed !== null && format.money(billed.price),
        },
      ],
      sums: [
        // What each thing costs stands above as it is without what a promotion takes off.
        ...(discount === 0
          ? []
          : [
              {
                label: order.promotion ?? document.discount,
                value: format.money({ amount: Amount.negate(discount), currency: order.total.currency }),
                isTotal: false,
              },
            ]),
        ...(invoice === null
          ? [{ label: document.total, value: format.money(order.total), isTotal: true }]
          : sumsOf({ ...invoice, currency: invoice.total.currency, total: invoice.total.amount }, words)),
      ],
    }),
  );
};
