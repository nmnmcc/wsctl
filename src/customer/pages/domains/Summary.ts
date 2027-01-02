/** The first page about a domain: until when it is registered, where it leads, and what it is set to. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { keptFacts } from "#components/CustomFields";
import { endsOf, LatePrices, phaseOf } from "#components/domain/Late";
import { Lines } from "#components/Lines";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Day, Facts, Status } from "#components/Show";
import { InvoiceBadge, OwnDomainBadge } from "#components/Status";
import { type Event, Timeline } from "#components/Timeline";
import { Words } from "#components/Words";
import { addYears, type CalendarDate, daysUntil } from "#domain/CalendarDate";
import type { Money } from "#domain/Money";
import { OwnDomainView } from "#domain/OwnDomains";
import { nameOf } from "#domain/Registrant";
import { isLiveDomain, isOpenDomain } from "#domain/Vocabulary";
import { priceWithTerm } from "#localization/Priced";

import { History } from "../../History.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Charged } from "../billing/Charged.ts";
import { GetInvoice } from "../billing/OwnInvoice.ts";
import { payLink } from "../billing/PayLink.ts";
import { priceName } from "../products/Cells.ts";
import { Running } from "../withdrawals/Running.ts";
import { hrefOf } from "./Address.ts";
import { DomainMenu } from "./Deeds.ts";
import { Extras } from "./Extras.ts";
import { Tabs } from "./Frame.ts";
import { Leads } from "./Leads.ts";
import { partsOf, rightsOf } from "./Rights.ts";
import { Settings } from "./Settings.ts";

export const Summary = Html.component({
  name: "DomainSummary",
  props: Schema.Struct({ domain: OwnDomainView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    /** The invoice for its renewal, once it has expired without that. */
    unpaid: {
      query: GetInvoice,
      args: ({ props: { domain }, reads: { visit } }) => {
        const invoice = domain.outlook?.invoice ?? null;
        return phaseOf(domain) !== null && invoice !== null && rightsOf(visit, domain).may("billing")
          ? { params: { id: invoice.id } }
          : undefined;
      },
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, today } = words;
      const {
        incoming: { asked: ordered },
        overview: own,
      } = texts.domains;
      const { invoice: billing } = texts.billing;
      const { late: lateness } = messages.registry;
      const { domain } = h.props;
      const { expiresOn, id, kind, late, name, order, orderedOn, outlook, planned, registeredOn, registrant } = domain;
      const { inclusion, priceGuaranteedUntil, recurring, status, years } = domain;
      const rights = rightsOf(visit, domain);
      const { may } = rights;
      const parts = partsOf(rights, domain);
      const has = (part: (typeof parts)[number]) => Array.contains(parts, part);
      const isLive = isLiveDomain(status);
      const dayOf = (day: CalendarDate | null) => (day === null ? null : Day(h, words, day));

      const phase = phaseOf(domain);
      const unpaid = Option.getOrNull(AsyncResult.value(h.queries.unpaid));
      const failures = unpaid?.failures ?? [];
      const expired = phase === null || expiresOn === null ? null : expiresOn;
      const badge =
        expired === null
          ? OwnDomainBadge(h, words, domain)
          : Status(h, "bad", own.expiredFor(format.count(daysUntil(expired, today))));

      /** Until when it is registered. Nobody here knows that of one that has gone elsewhere. */
      const lastDay = status === "transferred_away" ? null : expiresOn;
      const invoice = outlook?.invoice ?? null;
      const payable = invoice === null ? null : payLink(invoice);
      /** What people come to the page for as it stands now. */
      const first =
        outlook === null || !may("orders")
          ? null
          : invoice !== null
            ? payable !== null &&
              LinkButton(h, {
                label: texts.billing.invoice.payAmount(format.money(outlook.price)),
                href: payable,
                look: "main",
              })
            : outlook.isAhead &&
              LinkButton(h, {
                label: phase === null ? texts.products.renew : lateness.renewFor(format.money(phase.total)),
                href: CustomerRoute.Renewals.href({ search: { renew: [id] } }),
                look: "main",
              });

      const menu = DomainMenu(h, {
        props: {
          subject: id,
          shown: has("dns") ? 1 : 0,
          entries: [
            has("dns") && { label: messages.registry.part.records, icon: "domain", href: hrefOf(name, "dns") },
            {
              label: messages.registry.whois.link,
              icon: "search",
              href: CustomerRoute.Whois.href({ params: { name } }),
            },
            has("transfer") && { label: texts.domains.parts.transfer, icon: "arrow", href: hrefOf(name, "transfer") },
            may("support") && {
              label: texts.titles.NewTicket,
              icon: "ticket",
              href: CustomerRoute.NewTicket.href({ search: { subject: format.host(name) } }),
            },
          ],
        },
      });

      const priceOf = (price: Money) => priceWithTerm(words, price, years);
      const method =
        outlook === null || outlook.method === null ? null : Charged(h, words, outlook.method, outlook.day);
      const figures =
        phase === null || expired === null
          ? Figures(h, [
              [own.registrant, nameOf(registrant)],
              // One that came from another registrar was registered there, and one that ended before it came never was.
              [ordered, registeredOn === null ? dayOf(orderedOn) : null],
              [
                own.registered,
                registeredOn !== null
                  ? Day(h, words, registeredOn)
                  : isOpenDomain(status) || kind === "transfer"
                    ? null
                    : own.never,
              ],
              [own.expires, dayOf(lastDay)],
              [messages.common.payMethods.method, method],
              [
                own.order,
                order === null
                  ? null
                  : may("orders")
                    ? h.a.attr("href", CustomerRoute.Order.href({ params: { id: order.id } })).children(order.number)
                    : order.number,
              ],
              [
                priceName(texts, visit),
                !isOpenDomain(status)
                  ? null
                  : h.div(
                      inclusion === null
                        ? priceOf(recurring)
                        : messages.invoice.includedWith(words.translate(inclusion.service.product)),
                      inclusion !== null &&
                        h.div
                          .class("small faint")
                          .children(
                            inclusion.until === null
                              ? messages.common.priceOtherwise(priceOf(inclusion.usual))
                              : messages.common.priceFrom(priceOf(inclusion.usual), format.day(inclusion.until)),
                          ),
                      planned !== null &&
                        h.div
                          .class("small faint")
                          .children(messages.common.priceFrom(priceOf(planned.price), format.day(planned.from))),
                    ),
              ],
              [
                messages.common.priceGuaranteedUntil,
                priceGuaranteedUntil !== null && priceGuaranteedUntil >= today && isOpenDomain(status)
                  ? dayOf(priceGuaranteedUntil)
                  : null,
              ],
            ])
          : Figures(h, [
              [own.expires, h.span.class("late").children(Day(h, words, expired))],
              [lateness.stage, lateness.stages[phase.stage]],
              [lateness.stageEnds[phase.stage], Day(h, words, phase.until)],
              [own.onceRenewed, Day(h, words, addYears(expired, years))],
              [
                texts.renewals.automatic,
                Array.isReadonlyArrayNonEmpty(failures)
                  ? Status(h, "bad", billing.failed)
                  : outlook === null
                    ? null
                    : outlook.isAutomatic
                      ? texts.products.on
                      : texts.products.off,
              ],
              [messages.common.payMethods.method, method],
            ]);

      const events: ReadonlyArray<Event> = [
        registeredOn === null ? [ordered, orderedOn] : [own.registered, registeredOn],
        ...(isLive && phase === null && outlook !== null && outlook.isAutomatic
          ? [[own.renewal(format.money(outlook.price)), outlook.day] satisfies Event]
          : [[own.expires, lastDay] satisfies Event]),
        ...Array.map(Array.dedupe(Array.map(failures, ({ at }) => format.dayOf(at))), (day): Event => [
          billing.failed,
          day,
        ]),
        ...(phase === null ? [] : endsOf(words, late)),
      ];

      const prices = phase !== null && LatePrices(h, words, late, phase);

      const [latest] = failures;
      const payment =
        unpaid !== null &&
        Part(
          h,
          { title: texts.progress.steps.payment },
          Lines(h, null, [
            {
              key: "invoice",
              name: billing.title(unpaid.number ?? ""),
              href: CustomerRoute.Invoice.href({ params: { id: unpaid.id } }),
              end: InvoiceBadge(h, words, unpaid),
            },
            ...(latest === undefined || latest.method === ""
              ? []
              : [
                  {
                    key: "method",
                    name: latest.method,
                    href: CustomerRoute.PayMethods.href({
                      search: latest.payMethodId === null ? {} : { edit: latest.payMethodId },
                    }),
                    end: Status(
                      h,
                      "bad",
                      latest.cause === null ? billing.failed : messages.vocabulary.failureCause[latest.cause],
                    ),
                  },
                ]),
          ]),
        );

      const told = keptFacts(words, domain.registryFields);
      const asked =
        Array.some(told, ([, kept]) => kept !== "") &&
        Part(h, { title: messages.registry.asked.title }, Facts(h, told));

      return Page(h, {
        props: { title: format.host(name), isPrivate: true },
        view: (page) =>
          h.article
            .class("stack stack-l")
            .children(
              Head(h, { title: page.title(h.h1), state: badge, actions: [first, menu] }),
              Tabs(h, words, texts, rights, domain),
              figures,
              Running(h, { props: { about: id } }),
              Timeline(h, words, isLive ? messages.vocabulary.domainStatus[status] : null, events),
              prices,
              isLive
                ? h.div
                    .class("beside")
                    .children(
                      h.div
                        .class("stack stack-l")
                        .children(Leads(h, { props: { domain } }), Extras(h, { props: { domain } }), asked),
                      h.aside
                        .class("stack stack-l")
                        .children(
                          payment,
                          Settings(h, { props: { domain, isWhole: true } }),
                          History(h, { props: { about: id } }),
                        ),
                    )
                : h.div.class("columns columns-l").children(History(h, { props: { about: id } }), asked),
            ),
      });
    },
  })
  .pipe(Component.provide(GetInvoice.layer));
