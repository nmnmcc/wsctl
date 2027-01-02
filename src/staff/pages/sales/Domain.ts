/** A domain: what state it is in, who it belongs to, and what can be done with it here and at its registrar. */
import { Array, type DateTime, Option, pipe, Predicate, Schema, Struct } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton } from "#components/Button";
import { keptFacts, withGaps } from "#components/CustomFields";
import { endsOf, LatePrices, phaseOf } from "#components/domain/Late";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { PartyLines } from "#components/PartyLines";
import { Detail, Figures, Part, PartLink } from "#components/Record";
import { Breaking, Day, Facts, Moment, Notice, Recent, Status } from "#components/Show";
import { DomainBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Timeline } from "#components/Timeline";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { type CalendarDate, daysUntil } from "#domain/CalendarDate";
import type { DomainNotice } from "#domain/Domains";
import type { Money } from "#domain/Money";
import { nameOf } from "#domain/Registrant";
import { isLiveDomain } from "#domain/Vocabulary";
import { moduleName } from "#localization/Cells";
import { sumsOf } from "#localization/Sums";

import { addresses } from "../../Client.ts";
import { CustomerBeside } from "../../CustomerBar.ts";
import { History } from "../../History.ts";
import { CustomerLink, OrderLink, ServiceLink } from "../../Links.ts";
import { NotesAbout } from "../../NotesAbout.ts";
import { PluginSections } from "../../PluginPages.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DecisionsOf } from "../logs/DecisionParts.ts";
import { MailBadge } from "../logs/MailParts.ts";
import { DomainForms } from "./DomainForms.ts";
import { headOf, HostLines } from "./DomainFrame.ts";
import { DomainLook } from "./DomainLook.ts";
import { DomainRegistry, DomainSettings } from "./DomainRegistry.ts";
import { GetDomain } from "./GetDomain.ts";
import { proofsOf } from "./NoticeProofs.ts";

/** What a renewal costs of something, if it goes on. */
interface Cost {
  readonly key: string;
  readonly name: string;
  readonly state: string;
  readonly amount: Money | null;
}

/** A notice about the expiry, for somebody who got it or still to come. */
interface Told extends Pick<DomainNotice, "days" | "expiresOn" | "message"> {
  readonly key: string;
  readonly recipient: string;
  readonly when: CalendarDate | DateTime.Utc;
  /** What became of it, once it was written. */
  readonly mail: DomainNotice["mails"][number] | null;
}

const Message = UiSchema.TaggedEnum({ Finished: {} });

const { Domain: address } = Router.navigable(StaffRoute);

export const Domain = Html.component({
  name: "Domain",
  props: Schema.Struct({ route: StaffRoute.subset(["Domain"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    domain: { query: GetDomain, args: ({ props: { route } }) => ({ params: route.params }) },
  },
})
  .make({
    init: () => null,
    update: {
      Finished: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, vocabulary } = messages;
      const { logs, sales, titles } = texts;
      const { domains, domain: own } = sales;
      const { form } = h.props.route.search;

      return LoadedPage(h, words, h.queries.domain, (domain) => {
        const { actions, customer, expiresOn, id, inclusion, order, recurring, registrant, registrar } = domain;
        const name = format.host(domain.name);

        const isLive = isLiveDomain(domain.status);
        const phase = phaseOf(domain);
        /** The last day of all stages, while it is in one of them. */
        const renewableUntil =
          phase === null ? null : Option.getOrNull(Option.map(Array.last(domain.late), Struct.get("until")));
        const told: ReadonlyArray<Told> = [
          // Before it expires the course says when the next one comes.
          ...(phase === null || expiresOn === null
            ? []
            : Array.map(Array.reverse(domain.noticesAhead), ({ message, on }) => ({
                key: `${message} ${on}`,
                message,
                expiresOn,
                days: daysUntil(expiresOn, on),
                recipient: "",
                when: on,
                mail: null,
              }))),
          ...Array.map(Array.flatMap(domain.notices, proofsOf), ({ createdAt, id: notice, mail, ...about }) => ({
            ...Struct.pick(about, ["days", "expiresOn", "message"]),
            key: `${notice} ${mail.recipient}`,
            recipient: mail.recipient,
            when: mail.sentAt ?? createdAt,
            mail,
          })),
        ];
        /** What was seen of it. Once it has expired, that says what its customer is missing. */
        const Seen = () =>
          isLive &&
          visit.site.looksAtDomains &&
          DomainLook(h, { props: { id, expired: phase === null ? null : domain.nameservers } });
        const { due, subtotal, taxInclusive, taxes } = domain.renewal;
        /** The domain and what it has beside its name, for the time that a renewal pays for. */
        const costs: Array.NonEmptyReadonlyArray<Cost> = [
          { key: "domain", name: titles.Domain, state: vocabulary.domainStatus[domain.status], amount: recurring },
          ...Array.map(domain.extras, ({ endsOn, extra, status, yearly }) => ({
            key: extra,
            name: vocabulary.domainExtra[extra],
            state: endsOn === null ? vocabulary.extraStatus[status] : own.endsOn(format.day(endsOn)),
            amount:
              endsOn === null && status === "active"
                ? { ...yearly, amount: Amount.times(yearly.amount, domain.years) }
                : null,
          })),
          // One that is about to end is there already, and can be had again.
          ...pipe(
            domain.extrasLeft,
            Array.map(Struct.get("extra")),
            Array.filter((extra) => !Array.some(domain.extras, (one) => one.extra === extra)),
            Array.map((extra) => ({ key: extra, name: vocabulary.domainExtra[extra], state: own.isOff, amount: null })),
          ),
        ];
        const { notices, ...head } = headOf(h, domain, null);

        return Page(h, {
          props: { title: name },
          view: (page) =>
            h.div.class("as-is").children(
              Detail(
                h,
                {
                  title: page.title(h.h1),
                  state: DomainBadge(h, words, domain.status),
                  ...head,
                  notices: [...notices, registrar === null && Notice(h, "info", own.noRegistrar)],
                  figures: Figures(h, [
                    [titles.Customer, CustomerLink(h, words, visit, customer)],
                    [
                      domains.expiresOn,
                      expiresOn === null
                        ? null
                        : h.span.class(phase === null ? "" : "late").children(Day(h, words, expiresOn)),
                    ],
                    [own.autoRenew, domain.autoRenew ? own.isOn : own.isOff],
                    [
                      own.renewableUntil,
                      renewableUntil === null ? null : h.span.class("late").children(Day(h, words, renewableUntil)),
                    ],
                    [
                      sales.price,
                      h.div(
                        sales.priceFor(format.money(recurring), format.count(domain.years)),
                        inclusion !== null &&
                          h.div
                            .class("faint small")
                            .children(
                              inclusion.until === null
                                ? common.priceOtherwise(format.money(inclusion.usual))
                                : common.priceFrom(format.money(inclusion.usual), format.day(inclusion.until)),
                            ),
                      ),
                    ],
                    [
                      vocabulary.domainField.includedIn,
                      inclusion === null ? null : ServiceLink(h, words, visit, inclusion.service),
                    ],
                    [
                      sales.priceChange.next,
                      domain.planned === null
                        ? null
                        : common.priceFrom(format.money(domain.planned.price), format.day(domain.planned.from)),
                    ],
                    [
                      common.priceGuaranteedUntil,
                      domain.priceGuaranteedUntil === null ? null : Day(h, words, domain.priceGuaranteedUntil),
                    ],
                    [domains.registrar, registrar === null ? null : moduleName(registrar, words.naming)],
                    [
                      own.orderedFrom,
                      domain.ordered === null
                        ? null
                        : h.div(
                            domain.ordered.recipient,
                            h.div.class("faint small").children(Moment(h, words, domain.ordered.sentAt)),
                            !domain.ordered.isOpen &&
                              h.div.class("faint small").children(texts.entrance.installation.expired),
                          ),
                    ],
                  ]),
                  timeline: Timeline(h, words, isLive ? vocabulary.domainStatus[domain.status] : null, [
                    [sales.orderedOn, domain.orderedOn],
                    [sales.enter.registeredOn, domain.registeredOn],
                    [
                      own.expiryNotice,
                      pipe(Array.head(domain.noticesAhead), Option.map(Struct.get("on")), Option.getOrNull),
                    ],
                    ...(domain.coming === null
                      ? []
                      : [[own.invoiceOf(format.money(domain.coming.amount)), domain.coming.on] as const]),
                    [sales.nextDue, domain.nextDue],
                    [domains.expiresOn, expiresOn],
                    ...(phase === null ? [] : endsOf(words, domain.late)),
                  ]),
                  aside: [
                    DomainSettings(h, { props: domain }),
                    h.section.class("stack").children(
                      h.h2(own.registrant),
                      PartyLines(h, words, {
                        name: nameOf(registrant),
                        company: registrant.organization,
                        address: domain.postal,
                        country: registrant.address.country,
                        taxId: "",
                      }),
                      Facts(h, [
                        [
                          words.messages.registry.person.email,
                          h.a.attr("href", `mailto:${registrant.email}`).children(Breaking(h, registrant.email)),
                        ],
                        [
                          words.messages.registry.person.phone,
                          h.a.attr("href", `tel:${registrant.phone}`).children(format.phone(registrant.phone)),
                        ],
                      ]),
                    ),
                    Part(
                      h,
                      { title: vocabulary.domainKind[domain.kind] },
                      Facts(h, [
                        [sales.orderedOn, domain.orderedOn === null ? null : Day(h, words, domain.orderedOn)],
                        [
                          sales.enter.registeredOn,
                          domain.registeredOn === null ? null : Day(h, words, domain.registeredOn),
                        ],
                        [sales.first, format.money(domain.first)],
                        [titles.Order, order === null ? null : OrderLink(h, visit, order)],
                        [titles.Service, domain.website === null ? null : ServiceLink(h, words, visit, domain.website)],
                        [
                          messages.registry.nameLanguage,
                          domain.language === null ? null : format.language(domain.language),
                        ],
                      ]),
                    ),
                    domain.notes !== "" && Part(h, { title: sales.notes }, h.p.class("written").children(domain.notes)),
                    CustomerBeside(h, { props: { customer } }),
                    NotesAbout(h, { props: { about: { _tag: "Domain", id: domain.id } } }),
                    History(h, { props: { kind: "Domain", id } }),
                  ],
                },
                phase !== null && LatePrices(h, words, domain.late, phase),
                DecisionsOf(h, { props: { kind: "Domain", id } }),
                phase !== null && Seen(),
                Array.contains(actions, "sync")
                  ? DomainRegistry(h, { props: domain })
                  : // Without a registrar that tells them, there is only what staff have noted.
                    Array.isReadonlyArrayNonEmpty(domain.nameservers) &&
                      Part(h, { title: own.nameservers }, HostLines(h, domain.nameservers)),
                phase === null && Seen(),
                Array.isReadonlyArrayNonEmpty(domain.registryFields) &&
                  h.section.class("stack").children(
                    h.div.class("row-apart").children(
                      h.h2(messages.registry.asked.title),
                      visit.may("services.commands") &&
                        PartLink(h, words, {
                          href: StaffRoute.Domain.href({ params: { id }, search: { form: "registry" } }),
                          label: common.edit,
                          of: messages.registry.asked.title,
                        }),
                    ),
                    Facts(h, withGaps(words, keptFacts(words, domain.registryFields))),
                  ),
                Part(
                  h,
                  { title: own.costs.title },
                  Table(h, words, {
                    rows: costs,
                    key: ({ key }) => key,
                    columns: [
                      { name: sales.order.item, cell: ({ name: what }) => what },
                      { name: own.costs.term, cell: () => sales.order.years(format.count(domain.years)) },
                      { name: sales.state, cell: ({ state }) => state },
                      {
                        name: own.renewal,
                        isNumber: true,
                        cell: ({ amount }) => (amount === null ? "–" : format.money(amount)),
                      },
                    ],
                    sums:
                      costs.length === 1 && Array.isReadonlyArrayEmpty(taxes)
                        ? []
                        : sumsOf(
                            {
                              currency: due.currency,
                              subtotal: subtotal.amount,
                              taxes,
                              taxInclusive,
                              total: due.amount,
                            },
                            words,
                          ),
                  }),
                ),
                Array.isReadonlyArrayNonEmpty(told) &&
                  Part(
                    h,
                    {
                      title: own.notices.title,
                      // Registries ask for the proof.
                      more:
                        Array.isReadonlyArrayNonEmpty(domain.notices) &&
                        DownloadButton(h, visit.site, {
                          label: logs.mails.download,
                          look: "text",
                          path: addresses.staffDomains.noticeFile({ params: { id } }),
                        }),
                    },
                    Table(h, words, {
                      rows: told,
                      key: ({ key }) => key,
                      empty: { text: own.notices.none, add: null },
                      columns: [
                        { name: own.notices.message, cell: ({ message }) => own.notices.about[message] },
                        { name: domains.expiresOn, cell: (notice) => Day(h, words, notice.expiresOn) },
                        { name: own.notices.days, cell: ({ days }) => format.number(days), isNumber: true },
                        { name: logs.mails.to, cell: ({ recipient }) => recipient },
                        {
                          name: logs.when,
                          cell: ({ when }) => (Predicate.isString(when) ? Day(h, words, when) : Recent(h, words, when)),
                        },
                        {
                          name: logs.calls.result,
                          cell: ({ mail }) =>
                            mail === null ? Status(h, "quiet", own.notices.planned) : MailBadge(h, texts, mail),
                        },
                      ],
                    }),
                  ),
                ...PluginSections(h, visit, { _tag: "Domain", id }, h.props.route),
              ),
              DomainForms(h, {
                props: { domain, form: form ?? null, back: StaffRoute.Domain.href({ params: { id } }) },
                onEmit: { Finished: () => Message.Finished() },
              }),
            ),
        });
      });
    },
  })
  .pipe(Component.provide(GetDomain.layer));
