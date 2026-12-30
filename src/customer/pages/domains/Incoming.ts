/** The first page about a domain that is not here yet: what it waits for, and what it will be set to. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { SettingLines } from "#components/Lines";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Day, Moment } from "#components/Show";
import { InvoiceBadge, OwnDomainBadge } from "#components/Status";
import { Timeline } from "#components/Timeline";
import { Words } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import { OwnDomainView } from "#domain/OwnDomains";
import { nameOf } from "#domain/Registrant";

import { History } from "../../History.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { payLink } from "../billing/PayLink.ts";
import { CancelButton, GetOrder } from "../orders/GetOrder.ts";
import { Progress, stageOf } from "../orders/Progress.ts";
import { priceName } from "../products/Cells.ts";
import { RenewalSwitch } from "../renewals/AutoRenewal.ts";
import { Running } from "../withdrawals/Running.ts";
import { hrefOf } from "./Address.ts";
import { LockSwitch } from "./Deeds.ts";
import { partsOf, rightsOf } from "./Rights.ts";
import { BeginTransfer, isAsked, TransferCode } from "./TransferCode.ts";

export const Incoming = Html.component({
  name: "Incoming",
  props: Schema.Struct({ domain: OwnDomainView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    order: {
      query: GetOrder,
      args: ({ props: { domain }, reads: { visit } }) =>
        domain.order !== null && rightsOf(visit, domain).may("orders")
          ? { params: { id: domain.order.id } }
          : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { forwarding, incoming: own, overview, parts, settings } = texts.domains;
      const { domain } = h.props;
      const { autoRenew, extras, goesOnTo, id, kind, name, nameservers, recurring, registeredOn, registrant } = domain;
      const { locksThen, status, underWay, years } = domain;
      const rights = rightsOf(visit, domain);
      const { can, may } = rights;
      const order = Option.getOrNull(AsyncResult.value(h.queries.order));
      const invoice = order?.invoice ?? null;
      const payable = invoice === null ? null : payLink(invoice);
      const host = format.host(name);
      const dayOf = (day: CalendarDate | null) => (day === null ? null : Day(h, words, day));
      const edit = (what: string, href: string) =>
        h.a
          .attrs({ href, "aria-label": messages.common.about(messages.common.edit, what) })
          .children(messages.common.edit);
      const isUnpaid = invoice !== null && stageOf(order) === "payment";

      return Page(h, {
        props: { title: host, isPrivate: true },
        view: (page) =>
          h.article.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              state: isUnpaid ? InvoiceBadge(h, words, invoice) : OwnDomainBadge(h, words, domain),
              actions: [
                isUnpaid &&
                  payable !== null &&
                  may("billing") &&
                  LinkButton(h, {
                    label: texts.billing.invoice.pay,
                    href: payable,
                    look: "main",
                  }),
                may("support") &&
                  LinkButton(h, {
                    label: texts.titles.NewTicket,
                    href: CustomerRoute.NewTicket.href({ search: { subject: host } }),
                  }),
                order !== null &&
                  order.isCancellable &&
                  CancelButton(h, {
                    props: {
                      subject: order.id,
                      label: texts.orders.cancel,
                      success: texts.orders.cancelled,
                      doubt: { question: texts.orders.cancel, consequence: texts.orders.withInvoice },
                    },
                  }),
              ],
            }),
            Figures(h, [
              [overview.registrant, underWay === null ? nameOf(registrant) : null],
              [own.asked, underWay === null ? Day(h, words, registeredOn) : null],
              [own.from, underWay?.from ?? null],
              [own.begun, underWay === null ? null : Moment(h, words, underWay.begunAt)],
              [own.comesBy, dayOf(underWay?.comesBy ?? null)],
              [own.expiresThen, dayOf(underWay?.expiresThen ?? null)],
              [
                overview.order,
                domain.order === null
                  ? null
                  : may("orders")
                    ? h.a
                        .attr("href", CustomerRoute.Order.href({ params: { id: domain.order.id } }))
                        .children(domain.order.number)
                    : domain.order.number,
              ],
              [
                priceName(texts, visit),
                years === 1
                  ? texts.store.price.annually(format.money(recurring))
                  : texts.products.perYears(format.money(recurring), format.number(years)),
              ],
            ]),
            domain.transfer !== null &&
              isAsked(domain.transfer) &&
              may("domains.change") &&
              TransferCode(h, words, texts, { id, isUrgent: !isUnpaid, transfer: domain.transfer }),
            Running(h, { props: { about: id } }),
            underWay === null
              ? Progress(h, words, texts, {
                  order,
                  operator: visit.site.companyName,
                  last: messages.vocabulary.domainKind[kind],
                  what: own.task[kind](host),
                  waitsUntil: domain.waitsUntil,
                  missing: domain.transfer?.lacksCode === true ? texts.store.domain.authCode : null,
                })
              : Timeline(
                  h,
                  words,
                  underWay.progress === null
                    ? messages.vocabulary.domainStatus[status]
                    : own.steps[underWay.progress.step],
                  [
                    [own.asked, registeredOn],
                    [own.begun, format.dayOf(underWay.begunAt)],
                    [own.comesBy, underWay.comesBy],
                    [overview.renewal(format.money(recurring)), autoRenew ? underWay.expiresThen : null],
                  ],
                ),
            h.div.class("columns columns-l").children(
              Part(
                h,
                { title: settings.title },
                SettingLines(h, [
                  {
                    key: "renewal",
                    name: texts.renewals.automatic,
                    end: RenewalSwitch(h, {
                      props: {
                        subject: { _tag: "Domain", id },
                        id: `renewal-${id}`,
                        isOn: autoRenew,
                        isOff: !may("domains.change"),
                        label: texts.renewals.automatic,
                        isBare: true,
                        told: { on: texts.renewals.turnedOn(host), off: texts.renewals.turnedOff(host) },
                      },
                    }),
                  },
                  ...Array.map(extras, ({ extra, status: how }) => ({
                    key: extra,
                    name: messages.vocabulary.domainExtra[extra],
                    end: h.span(messages.vocabulary.extraStatus[how]),
                  })),
                  // Where it goes on to once it is here.
                  ...(goesOnTo === null || goesOnTo.web === null
                    ? []
                    : [{ key: "web", name: forwarding.web, end: h.span(`https://${format.host(goesOnTo.site)}`) }]),
                  ...(goesOnTo?.mail === true
                    ? [{ key: "mail", name: forwarding.mail, end: h.span(`@${format.host(goesOnTo.site)}`) }]
                    : []),
                  ...(Array.contains(partsOf(rights, domain), "forwarding")
                    ? [
                        {
                          key: "forwarding",
                          name: parts.forwarding,
                          end: edit(parts.forwarding, hrefOf(name, "forwarding")),
                        },
                      ]
                    : []),
                  ...(can("lock")
                    ? [
                        {
                          key: "lock",
                          name: settings.lock,
                          end: LockSwitch(h, {
                            props: {
                              subject: id,
                              id: `lock-${id}`,
                              isOn: locksThen === true,
                              isOff: !may("domains.change"),
                              isBare: true,
                              label: settings.lock,
                              told: { on: settings.locked(host), off: settings.unlocked(host) },
                            },
                          }),
                        },
                      ]
                    : []),
                  {
                    key: "registrant",
                    name: overview.registrant,
                    about: nameOf(registrant),
                    end: can("contacts") && edit(overview.registrant, hrefOf(name, "contacts")),
                  },
                  ...(Array.isReadonlyArrayEmpty(nameservers) && !can("nameservers")
                    ? []
                    : [
                        {
                          key: "servers",
                          name: settings.servers,
                          about: Array.join(Array.map(nameservers, format.host), ", "),
                          end:
                            can("nameservers") &&
                            edit(settings.servers, CustomerRoute.DomainServers.href({ params: { name } })),
                        },
                      ]),
                ]),
              ),
              // Until it is here nothing but its order has a history.
              History(h, { props: { about: domain.order?.id ?? id } }),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([GetOrder.layer, BeginTransfer.layer]));
